import { errorResponse, okResponse } from "@/lib/api-response";
import { processSignedWebhook } from "@/lib/webhook-service";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature") ?? "";
  const eventIdHeader = request.headers.get("x-razorpay-event-id");

  const result = await processSignedWebhook({
    rawBody,
    signature,
    eventIdHeader,
  });

  if (!result.ok) {
    return errorResponse(result.code, result.message, result.status);
  }

  return okResponse(result.data, result.status);
}
