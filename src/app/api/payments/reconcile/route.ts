import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/server";
import { getCurrentUserWithRole } from "@/lib/auth";
import { errorResponse, okResponse } from "@/lib/api-response";
import { reconcileBookingPayments } from "@/lib/payment-service";

const reconcileSchema = z.object({
  bookingId: z.string().uuid("Invalid booking ID."),
});

export async function POST(request: Request) {
  const user = await getCurrentUserWithRole();
  if (!user) {
    return errorResponse("UNAUTHORIZED", "Please log in.", 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_JSON", "Invalid request body.", 400);
  }

  const parsed = reconcileSchema.safeParse(body);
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
      "Server configuration is incomplete.",
      500
    );
  }

  const { data: booking } = await admin
    .from("bookings")
    .select("id, user_id")
    .eq("id", parsed.data.bookingId)
    .single();

  if (!booking) {
    return errorResponse("NOT_FOUND", "Booking not found.", 404);
  }

  if (booking.user_id !== user.id && user.role !== "organizer") {
    return errorResponse("FORBIDDEN", "Not allowed to reconcile this booking.", 403);
  }

  try {
    const result = await reconcileBookingPayments(admin, booking.id);
    return okResponse(result);
  } catch (err) {
    console.error("Reconcile error:", err);
    return errorResponse(
      "RECONCILE_FAILED",
      "Could not reach Razorpay to recheck payment.",
      502
    );
  }
}
