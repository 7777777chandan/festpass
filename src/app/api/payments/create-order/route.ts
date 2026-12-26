import { z } from "zod";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { errorResponse, okResponse } from "@/lib/api-response";
import { checkRateLimit } from "@/lib/rate-limit";
import { createRazorpayOrder } from "@/lib/razorpay";

const createOrderSchema = z.object({
  bookingId: z.string().uuid("Invalid booking ID."),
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

  const allowed = await checkRateLimit(`order:${user.id}`, 10, 60);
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

  const parsed = createOrderSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid booking ID.",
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

  if (
    booking.status !== "held" ||
    !booking.hold_expires_at ||
    new Date(booking.hold_expires_at).getTime() <= Date.now()
  ) {
    return errorResponse(
      "HOLD_EXPIRED",
      "Your 5-minute hold has expired. Please reserve a seat again.",
      409
    );
  }

  const eventObj = Array.isArray(booking.events)
    ? booking.events[0]
    : booking.events;
  if (!eventObj) {
    return errorResponse("EVENT_NOT_FOUND", "Event not found.", 404);
  }

  const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
  if (!keyId) {
    return errorResponse(
      "SERVER_CONFIG_ERROR",
      "Razorpay key is not configured.",
      500
    );
  }

  const timeoutSeconds = Math.max(
    15,
    Math.floor((new Date(booking.hold_expires_at).getTime() - Date.now()) / 1000)
  );

  // Reuse existing order ID on retries
  if (booking.razorpay_order_id) {
    return okResponse({
      orderId: booking.razorpay_order_id,
      amountPaise: eventObj.price_paise,
      currency: "INR",
      keyId,
      timeoutSeconds,
    });
  }

  try {
    const order = await createRazorpayOrder({
      amountPaise: eventObj.price_paise,
      receipt: booking.id,
      notes: {
        booking_id: booking.id,
        user_id: user.id,
      },
    });

    const { data: updated } = await admin
      .from("bookings")
      .update({
        razorpay_order_id: order.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", booking.id)
      .is("razorpay_order_id", null)
      .select("razorpay_order_id")
      .maybeSingle();

    let finalOrderId = updated?.razorpay_order_id;
    if (!finalOrderId) {
      const { data: refetch } = await admin
        .from("bookings")
        .select("razorpay_order_id")
        .eq("id", booking.id)
        .single();
      finalOrderId = refetch?.razorpay_order_id ?? order.id;
    }

    return okResponse({
      orderId: finalOrderId,
      amountPaise: eventObj.price_paise,
      currency: "INR",
      keyId,
      timeoutSeconds,
    });
  } catch (err) {
    console.error("Failed to create Razorpay order:", err);
    return errorResponse(
      "ORDER_CREATION_FAILED",
      "Could not start payment with Razorpay. Please try again.",
      502
    );
  }
}
