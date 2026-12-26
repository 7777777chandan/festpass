import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { errorResponse, okResponse } from "@/lib/api-response";
import { checkRateLimit } from "@/lib/rate-limit";

const reserveSchema = z.object({
  eventId: z.string().uuid("Invalid event ID."),
});

interface ReserveRpcResult {
  ok: boolean;
  code?: string;
  message?: string;
  already_exists?: boolean;
  booking?: {
    id: string;
    event_id: string;
    user_id: string;
    status: string;
    hold_expires_at: string | null;
    razorpay_order_id: string | null;
  };
  server_now?: string;
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return errorResponse(
      "UNAUTHORIZED",
      "Please log in to reserve a seat.",
      401
    );
  }

  const allowed = await checkRateLimit(`reserve:${user.id}`, 10, 60);
  if (!allowed) {
    return errorResponse(
      "RATE_LIMITED",
      "Too many reservation attempts. Please wait a minute and try again.",
      429
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_JSON", "Invalid request body.", 400);
  }

  const parsed = reserveSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid event ID.",
      400
    );
  }

  const { data, error } = await supabase.rpc("reserve_seat", {
    p_event_id: parsed.data.eventId,
  });

  if (error) {
    console.error("reserve_seat RPC error:", error.message);
    return errorResponse(
      "RESERVE_FAILED",
      "Could not reserve a seat right now. Please try again.",
      500
    );
  }

  const result = data as ReserveRpcResult | null;
  if (!result || !result.ok) {
    const status = result?.code === "SOLD_OUT" ? 409 : 400;
    return errorResponse(
      result?.code ?? "RESERVE_FAILED",
      result?.message ?? "Could not reserve a seat.",
      status
    );
  }

  return okResponse({
    booking: result.booking,
    alreadyExists: Boolean(result.already_exists),
    serverNow: result.server_now,
  });
}
