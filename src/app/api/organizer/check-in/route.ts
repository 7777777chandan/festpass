import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/server";
import { getCurrentUserWithRole } from "@/lib/auth";
import { errorResponse, okResponse } from "@/lib/api-response";
import { checkRateLimit } from "@/lib/rate-limit";

const checkInSchema = z.object({
  token: z
    .string()
    .trim()
    .min(1, "Enter or scan a ticket code.")
    .max(200, "Ticket code is too long."),
});

interface CheckInRpcResult {
  ok: boolean;
  result: "admitted" | "already_used" | "invalid";
  booking_id: string | null;
  checked_in_at: string | null;
}

export async function POST(request: Request) {
  const user = await getCurrentUserWithRole();
  if (!user) {
    return errorResponse("UNAUTHORIZED", "Please log in.", 401);
  }
  if (user.role !== "organizer") {
    return errorResponse(
      "FORBIDDEN",
      "Only organizers can check in tickets.",
      403
    );
  }

  const allowed = await checkRateLimit(`check-in:${user.id}`, 60, 60);
  if (!allowed) {
    return errorResponse(
      "RATE_LIMITED",
      "Too many check-in attempts. Please wait a minute.",
      429
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_JSON", "Invalid request body.", 400);
  }

  const parsed = checkInSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid ticket code.",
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

  const { data, error } = await admin.rpc("check_in", {
    p_ticket_token: parsed.data.token,
    p_organizer_id: user.id,
  });

  if (error || !data) {
    console.error("check_in RPC error:", error?.message);
    return errorResponse(
      "CHECK_IN_FAILED",
      "Could not verify ticket right now. Please try again.",
      500
    );
  }

  const rpcResult = data as CheckInRpcResult;
  let attendeeEmail: string | null = null;

  if (rpcResult.booking_id) {
    const { data: booking } = await admin
      .from("bookings")
      .select("user_id")
      .eq("id", rpcResult.booking_id)
      .single();

    if (booking?.user_id) {
      const { data: profile } = await admin
        .from("profiles")
        .select("email")
        .eq("id", booking.user_id)
        .single();
      attendeeEmail = (profile?.email as string | null) ?? null;
    }
  }

  return okResponse({
    result: rpcResult.result,
    bookingId: rpcResult.booking_id,
    checkedInAt: rpcResult.checked_in_at,
    attendeeEmail,
  });
}
