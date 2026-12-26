import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/server";
import { getCurrentUserWithRole } from "@/lib/auth";
import { errorResponse, okResponse } from "@/lib/api-response";
import { processRefund } from "@/lib/payment-service";

const retrySchema = z.object({
  paymentId: z.string().trim().min(1, "Payment ID is required.").max(120),
});

export async function POST(request: Request) {
  const user = await getCurrentUserWithRole();
  if (!user) {
    return errorResponse("UNAUTHORIZED", "Please log in.", 401);
  }
  if (user.role !== "organizer") {
    return errorResponse(
      "FORBIDDEN",
      "Only organizers can retry refunds.",
      403
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_JSON", "Invalid request body.", 400);
  }

  const parsed = retrySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid payment ID.",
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

  try {
    const result = await processRefund(admin, parsed.data.paymentId);
    if (!result.ok) {
      const status = result.status === "not_found" ? 404 : 502;
      return errorResponse(
        result.status === "not_found" ? "NOT_FOUND" : "REFUND_FAILED",
        result.error ?? "Refund retry failed. Please try again.",
        status
      );
    }

    return okResponse(result);
  } catch (err) {
    console.error("Refund retry error:", err);
    return errorResponse(
      "REFUND_FAILED",
      "Could not process refund with Razorpay.",
      502
    );
  }
}
