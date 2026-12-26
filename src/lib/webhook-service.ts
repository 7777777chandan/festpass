import crypto from "node:crypto";
import { createAdminClient } from "@/lib/supabase/server";
import { verifyWebhookSignature } from "@/lib/razorpay";
import { confirmAndMaybeRefund } from "@/lib/payment-service";

export interface RazorpayWebhookPayload {
  event: string;
  payload?: {
    payment?: {
      entity?: {
        id: string;
        order_id: string;
        amount: number;
        currency: string;
        status: string;
        error_description?: string | null;
        notes?: Record<string, string>;
      };
    };
    order?: {
      entity?: {
        id: string;
        notes?: Record<string, string>;
      };
    };
    refund?: {
      entity?: {
        id: string;
        payment_id: string;
        status: string;
      };
    };
  };
}

export type WebhookResult =
  | {
      ok: true;
      status: 200;
      data: {
        deduplicated?: boolean;
        processed?: boolean;
        eventId: string;
        eventType?: string;
      };
    }
  | {
      ok: false;
      status: 400 | 401 | 500;
      code: string;
      message: string;
    };

export async function processSignedWebhook(params: {
  rawBody: string;
  signature: string;
  eventIdHeader?: string | null;
}): Promise<WebhookResult> {
  if (
    !verifyWebhookSignature({
      rawBody: params.rawBody,
      signature: params.signature,
    })
  ) {
    return {
      ok: false,
      status: 401,
      code: "INVALID_SIGNATURE",
      message: "Invalid webhook signature.",
    };
  }

  let parsed: RazorpayWebhookPayload;
  try {
    parsed = JSON.parse(params.rawBody) as RazorpayWebhookPayload;
  } catch {
    return {
      ok: false,
      status: 400,
      code: "INVALID_JSON",
      message: "Invalid webhook JSON.",
    };
  }

  const eventId =
    params.eventIdHeader ||
    crypto.createHash("sha256").update(params.rawBody).digest("hex");
  const eventType = parsed.event ?? "unknown";

  const admin = createAdminClient();
  if (!admin) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_CONFIG_ERROR",
      message: "Missing service role key.",
    };
  }

  // Deduplicate: skip only if already processed successfully
  const { data: existingEvent } = await admin
    .from("webhook_events")
    .select("event_id, processed_at")
    .eq("event_id", eventId)
    .maybeSingle();

  if (existingEvent?.processed_at) {
    return {
      ok: true,
      status: 200,
      data: { deduplicated: true, eventId },
    };
  }

  await admin.from("webhook_events").upsert(
    {
      event_id: eventId,
      type: eventType,
      payload: parsed,
      processed_at: null,
    },
    { onConflict: "event_id" }
  );

  try {
    const paymentEntity = parsed.payload?.payment?.entity;
    const orderEntity = parsed.payload?.order?.entity;
    const refundEntity = parsed.payload?.refund?.entity;

    if (eventType === "payment.captured" || eventType === "order.paid") {
      if (paymentEntity && paymentEntity.status === "captured") {
        let bookingId =
          paymentEntity.notes?.booking_id ?? orderEntity?.notes?.booking_id;
        if (!bookingId && paymentEntity.order_id) {
          const { data: b } = await admin
            .from("bookings")
            .select("id")
            .eq("razorpay_order_id", paymentEntity.order_id)
            .maybeSingle();
          bookingId = b?.id;
        }

        if (bookingId) {
          await confirmAndMaybeRefund(admin, {
            bookingId,
            paymentId: paymentEntity.id,
            orderId: paymentEntity.order_id,
            amountPaise: paymentEntity.amount,
            currency: paymentEntity.currency,
          });
        }
      }
    } else if (eventType === "payment.failed") {
      if (paymentEntity) {
        let bookingId = paymentEntity.notes?.booking_id;
        if (!bookingId && paymentEntity.order_id) {
          const { data: b } = await admin
            .from("bookings")
            .select("id")
            .eq("razorpay_order_id", paymentEntity.order_id)
            .maybeSingle();
          bookingId = b?.id;
        }

        if (bookingId) {
          // Only record failed if this payment wasn't already captured (out-of-order safety)
          const { data: existingPay } = await admin
            .from("payments")
            .select("status")
            .eq("razorpay_payment_id", paymentEntity.id)
            .maybeSingle();

          if (!existingPay) {
            await admin.from("payments").insert({
              razorpay_payment_id: paymentEntity.id,
              booking_id: bookingId,
              razorpay_order_id: paymentEntity.order_id,
              amount_paise: paymentEntity.amount,
              currency: (paymentEntity.currency || "INR").toUpperCase(),
              status: "failed",
              refund_error: paymentEntity.error_description ?? null,
            });
          }
        }
      }
    } else if (eventType === "refund.processed") {
      if (refundEntity) {
        const { data: pay } = await admin
          .from("payments")
          .update({
            status: "refunded",
            refund_id: refundEntity.id,
            refund_error: null,
            updated_at: new Date().toISOString(),
          })
          .eq("razorpay_payment_id", refundEntity.payment_id)
          .select("booking_id")
          .maybeSingle();

        if (pay?.booking_id) {
          await admin
            .from("bookings")
            .update({
              status: "refunded",
              updated_at: new Date().toISOString(),
            })
            .eq("id", pay.booking_id)
            .in("status", ["refund_pending", "refund_failed"]);
        }
      }
    } else if (eventType === "refund.failed") {
      if (refundEntity) {
        const { data: pay } = await admin
          .from("payments")
          .update({
            status: "refund_failed",
            refund_id: refundEntity.id,
            refund_error: "Razorpay reported refund failure.",
            updated_at: new Date().toISOString(),
          })
          .eq("razorpay_payment_id", refundEntity.payment_id)
          .select("booking_id")
          .maybeSingle();

        if (pay?.booking_id) {
          await admin
            .from("bookings")
            .update({
              status: "refund_failed",
              updated_at: new Date().toISOString(),
            })
            .eq("id", pay.booking_id)
            .eq("status", "refund_pending");
        }
      }
    }

    // Mark processed ONLY after all DB work succeeds
    await admin
      .from("webhook_events")
      .update({ processed_at: new Date().toISOString() })
      .eq("event_id", eventId);

    return {
      ok: true,
      status: 200,
      data: { processed: true, eventId, eventType },
    };
  } catch (err) {
    console.error("Webhook processing error:", err);
    return {
      ok: false,
      status: 500,
      code: "WEBHOOK_PROCESSING_FAILED",
      message: "Webhook processing failed; retry will be accepted.",
    };
  }
}
