import { z } from "zod";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { errorResponse, okResponse } from "@/lib/api-response";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  createRazorpayOrder,
  generateMockId,
  signWebhookPayload,
} from "@/lib/razorpay";
import { processSignedWebhook } from "@/lib/webhook-service";

const mockCompleteSchema = z.object({
  bookingId: z.string().uuid("Invalid booking ID."),
  outcome: z.enum(["success", "failure", "late"]),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return errorResponse("UNAUTHORIZED", "Please log in to pay.", 401);
  }

  const allowed = await checkRateLimit(`order:${user.id}`, 15, 60);
  if (!allowed) {
    return errorResponse(
      "RATE_LIMITED",
      "Too many payment attempts. Please wait a minute and try again.",
      429
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_JSON", "Invalid request body.", 400);
  }

  const parsed = mockCompleteSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid mock payment request.",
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
    .select(
      "id, user_id, event_id, status, hold_expires_at, razorpay_order_id, events(id, name, price_paise)"
    )
    .eq("id", parsed.data.bookingId)
    .single();

  if (!booking || booking.user_id !== user.id) {
    return errorResponse("NOT_FOUND", "Booking not found.", 404);
  }

  if (booking.status === "confirmed") {
    return errorResponse(
      "ALREADY_CONFIRMED",
      "This booking is already confirmed.",
      409
    );
  }

  const eventObj = Array.isArray(booking.events)
    ? booking.events[0]
    : booking.events;
  if (!eventObj) {
    return errorResponse("EVENT_NOT_FOUND", "Event not found.", 404);
  }

  // Ensure an order exists via Beeceptor / Razorpay API base
  let orderId = booking.razorpay_order_id;
  if (!orderId) {
    try {
      const order = await createRazorpayOrder({
        amountPaise: eventObj.price_paise,
        receipt: booking.id,
        notes: {
          booking_id: booking.id,
          user_id: user.id,
        },
      });

      let candidateId = order.id;
      const { data: conflict } = await admin
        .from("bookings")
        .select("id")
        .eq("razorpay_order_id", candidateId)
        .neq("id", booking.id)
        .maybeSingle();

      if (conflict) {
        candidateId = generateMockId("order_mock");
      }

      const { data: updated } = await admin
        .from("bookings")
        .update({
          razorpay_order_id: candidateId,
          updated_at: new Date().toISOString(),
        })
        .eq("id", booking.id)
        .is("razorpay_order_id", null)
        .select("razorpay_order_id")
        .maybeSingle();

      orderId = updated?.razorpay_order_id ?? candidateId;
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Could not create order with mock payment gateway.";
      return errorResponse("ORDER_CREATION_FAILED", message, 502);
    }
  }

  const { outcome } = parsed.data;

  // For simulated late payment, expire the hold on the server before delivering the webhook
  // so confirm_payment executes its real late-payment / auto-refund logic.
  if (outcome === "late") {
    await admin
      .from("bookings")
      .update({
        hold_expires_at: new Date(Date.now() - 5000).toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", booking.id)
      .eq("status", "held");
  }

  const paymentId = generateMockId("pay_mock");
  const eventId = generateMockId("evt_mock");

  const webhookPayload =
    outcome === "failure"
      ? {
          event: "payment.failed",
          payload: {
            payment: {
              entity: {
                id: paymentId,
                order_id: orderId,
                amount: eventObj.price_paise,
                currency: "INR",
                status: "failed",
                error_description: "Simulated payment failure from mock checkout.",
                notes: { booking_id: booking.id },
              },
            },
          },
        }
      : {
          event: "payment.captured",
          payload: {
            payment: {
              entity: {
                id: paymentId,
                order_id: orderId,
                amount: eventObj.price_paise,
                currency: "INR",
                status: "captured",
                notes: { booking_id: booking.id },
              },
            },
          },
        };

  const rawBody = JSON.stringify(webhookPayload);
  let signature: string;
  try {
    signature = signWebhookPayload(rawBody);
  } catch {
    return errorResponse(
      "SERVER_CONFIG_ERROR",
      "Webhook signing secret is not configured.",
      500
    );
  }

  const webhookResult = await processSignedWebhook({
    rawBody,
    signature,
    eventIdHeader: eventId,
  });

  if (!webhookResult.ok) {
    return errorResponse(
      webhookResult.code,
      webhookResult.message,
      webhookResult.status
    );
  }

  return okResponse({
    outcome,
    orderId,
    paymentId,
    eventId,
    webhook: webhookResult.data,
  });
}
