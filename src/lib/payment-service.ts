import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createRazorpayRefund,
  fetchOrderPayments,
  fetchPaymentRefunds,
} from "@/lib/razorpay";

export interface ConfirmPaymentRpcResult {
  ok: boolean;
  code?: string;
  message?: string;
  idempotent?: boolean;
  action?:
    | "confirmed"
    | "confirmed_late"
    | "refund_duplicate"
    | "refund_late"
    | string;
  booking?: {
    id: string;
    status: string;
    ticket_token: string | null;
  };
  payment?: {
    razorpay_payment_id: string;
    status: string;
    amount_paise: number;
    refund_id: string | null;
  };
}

export async function processRefund(
  admin: SupabaseClient,
  paymentId: string
): Promise<{ ok: boolean; status: string; refundId?: string | null; error?: string }> {
  const { data: paymentRow, error: fetchErr } = await admin
    .from("payments")
    .select("razorpay_payment_id, booking_id, amount_paise, status, refund_id")
    .eq("razorpay_payment_id", paymentId)
    .single();

  if (fetchErr || !paymentRow) {
    return { ok: false, status: "not_found", error: "Payment record not found." };
  }

  // Never refund one payment twice
  if (paymentRow.status === "refunded" || paymentRow.refund_id) {
    return {
      ok: true,
      status: "refunded",
      refundId: paymentRow.refund_id,
    };
  }

  // Before retrying, check whether a refund already exists on Razorpay
  try {
    const existingRefunds = await fetchPaymentRefunds(paymentId);
    if (existingRefunds.length > 0) {
      const firstRefund = existingRefunds[0];
      await admin
        .from("payments")
        .update({
          status: "refunded",
          refund_id: firstRefund.id,
          refund_error: null,
          updated_at: new Date().toISOString(),
        })
        .eq("razorpay_payment_id", paymentId);

      await admin
        .from("bookings")
        .update({
          status: "refunded",
          updated_at: new Date().toISOString(),
        })
        .eq("id", paymentRow.booking_id)
        .in("status", ["refund_pending", "refund_failed"]);

      return { ok: true, status: "refunded", refundId: firstRefund.id };
    }
  } catch (err) {
    console.error("Failed to check existing Razorpay refunds:", err);
  }

  // Mark refund_pending before calling Razorpay
  await admin
    .from("payments")
    .update({
      status: "refund_pending",
      updated_at: new Date().toISOString(),
    })
    .eq("razorpay_payment_id", paymentId);

  try {
    const refund = await createRazorpayRefund(paymentId, paymentRow.amount_paise);

    await admin
      .from("payments")
      .update({
        status: "refunded",
        refund_id: refund.id,
        refund_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("razorpay_payment_id", paymentId);

    // Only update booking status if it is awaiting refund (never undo confirmed!)
    await admin
      .from("bookings")
      .update({
        status: "refunded",
        updated_at: new Date().toISOString(),
      })
      .eq("id", paymentRow.booking_id)
      .in("status", ["refund_pending", "refund_failed"]);

    return { ok: true, status: "refunded", refundId: refund.id };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Refund request failed";
    await admin
      .from("payments")
      .update({
        status: "refund_failed",
        refund_error: message.slice(0, 500),
        updated_at: new Date().toISOString(),
      })
      .eq("razorpay_payment_id", paymentId);

    await admin
      .from("bookings")
      .update({
        status: "refund_failed",
        updated_at: new Date().toISOString(),
      })
      .eq("id", paymentRow.booking_id)
      .eq("status", "refund_pending");

    return { ok: false, status: "refund_failed", error: message };
  }
}

export async function confirmAndMaybeRefund(
  admin: SupabaseClient,
  params: {
    bookingId: string;
    paymentId: string;
    orderId: string;
    amountPaise: number;
    currency: string;
  }
): Promise<ConfirmPaymentRpcResult> {
  const { data, error } = await admin.rpc("confirm_payment", {
    p_booking_id: params.bookingId,
    p_razorpay_payment_id: params.paymentId,
    p_razorpay_order_id: params.orderId,
    p_amount_paise: params.amountPaise,
    p_currency: params.currency,
  });

  if (error || !data) {
    throw new Error(error?.message ?? "confirm_payment RPC failed");
  }

  const result = data as ConfirmPaymentRpcResult;
  if (
    result.ok &&
    (result.action === "refund_late" || result.action === "refund_duplicate")
  ) {
    await processRefund(admin, params.paymentId);
  }

  return result;
}

export async function reconcileBookingPayments(
  admin: SupabaseClient,
  bookingId: string
): Promise<{ ok: boolean; status: string; message: string }> {
  const { data: booking } = await admin
    .from("bookings")
    .select("id, status, razorpay_order_id")
    .eq("id", bookingId)
    .single();

  if (!booking) {
    return { ok: false, status: "not_found", message: "Booking not found." };
  }

  if (!booking.razorpay_order_id) {
    return {
      ok: true,
      status: booking.status,
      message: "No payment order created for this booking yet.",
    };
  }

  const payments = await fetchOrderPayments(booking.razorpay_order_id);
  const captured = payments.filter((p) => p.status === "captured");

  for (const payment of captured) {
    await confirmAndMaybeRefund(admin, {
      bookingId: booking.id,
      paymentId: payment.id,
      orderId: payment.order_id,
      amountPaise: payment.amount,
      currency: payment.currency,
    });
  }

  const { data: refreshed } = await admin
    .from("bookings")
    .select("status")
    .eq("id", bookingId)
    .single();

  return {
    ok: true,
    status: refreshed?.status ?? booking.status,
    message:
      captured.length > 0
        ? "Payment status synchronized with Razorpay."
        : "No captured payment found for this order yet.",
  };
}
