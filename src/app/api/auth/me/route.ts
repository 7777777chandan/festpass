import { getCurrentUserWithRole } from "@/lib/auth";
import { errorResponse, okResponse } from "@/lib/api-response";

export async function GET() {
  const user = await getCurrentUserWithRole();
  if (!user) {
    return errorResponse("UNAUTHORIZED", "Not signed in.", 401);
  }
  return okResponse({ user });
}
