import { z } from "zod";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { errorResponse, okResponse } from "@/lib/api-response";
import {
  fetchRazorpayPayment,
  verifyCheckoutSignature,
} from "@/lib/razorpay";
import { confirmAndMaybeRefund } from "@/lib/payment-service";

const verifySchema = z.object({
  bookingId: z.string().uuid("Invalid booking ID."),
  razorpay_order_id: z.string().min(1, "Missing order ID."),
  razorpay_payment_id: z.string().min(1, "Missing payment ID."),
  razorpay_signature: z.string().min(1, "Missing payment signature."),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return errorResponse("UNAUTHORIZED", "Please log in.", 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_JSON", "Invalid request body.", 400);
  }

  const parsed = verifySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid payment details.",
      400
    );
  }

  const admin = createAdminClient();
  if (!admin) {
    return errorResponse(
      "SERVER_CONFIG_ERROR",
      "Server payment configuration is incomplete.",
      500
    );
  }

  const { data: booking } = await admin
    .from("bookings")
    .select("id, user_id, razorpay_order_id")
    .eq("id", parsed.data.bookingId)
    .single();

  if (!booking || booking.user_id !== user.id) {
    return errorResponse("NOT_FOUND", "Booking not found.", 404);
  }

  if (booking.razorpay_order_id !== parsed.data.razorpay_order_id) {
    return errorResponse(
      "ORDER_MISMATCH",
      "Payment order does not match this booking.",
      400
    );
  }

  const validSig = verifyCheckoutSignature({
    orderId: parsed.data.razorpay_order_id,
    paymentId: parsed.data.razorpay_payment_id,
    signature: parsed.data.razorpay_signature,
  });

  if (!validSig) {
    return errorResponse(
      "INVALID_SIGNATURE",
      "Payment signature verification failed.",
      400
    );
  }

  try {
    const payment = await fetchRazorpayPayment(parsed.data.razorpay_payment_id);
    if (
      payment.status !== "captured" ||
      payment.order_id !== parsed.data.razorpay_order_id
    ) {
      return errorResponse(
        "PAYMENT_NOT_CAPTURED",
        "Payment is not captured yet. We will recheck shortly.",
        409
      );
    }

    const result = await confirmAndMaybeRefund(admin, {
      bookingId: booking.id,
      paymentId: payment.id,
      orderId: payment.order_id,
      amountPaise: payment.amount,
      currency: payment.currency,
    });

    if (!result.ok) {
      return errorResponse(
        result.code ?? "CONFIRM_FAILED",
        result.message ?? "Could not confirm booking.",
        400
      );
    }

    return okResponse(result);
  } catch (err) {
    console.error("Payment verification error:", err);
    return errorResponse(
      "VERIFY_FAILED",
      "Could not verify payment with Razorpay. Please check your booking status.",
      502
    );
  }
}
