import { errorResponse, okResponse } from "@/lib/api-response";
import { getActiveEventWithSeats } from "@/lib/event";

export async function GET() {
  const { event, summary } = await getActiveEventWithSeats();
  if (!event || !summary || !summary.ok) {
    return errorResponse("EVENT_NOT_FOUND", "Event could not be loaded.", 404);
  }
  return okResponse({ event, summary });
}
