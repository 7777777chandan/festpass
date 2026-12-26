import { createAdminClient } from "@/lib/supabase/server";
import { getCurrentUserWithRole } from "@/lib/auth";
import { errorResponse, okResponse } from "@/lib/api-response";
import { getOrganizerDashboardData } from "@/lib/organizer";

export async function GET(request: Request) {
  const user = await getCurrentUserWithRole();
  if (!user) {
    return errorResponse("UNAUTHORIZED", "Please log in.", 401);
  }
  if (user.role !== "organizer") {
    return errorResponse(
      "FORBIDDEN",
      "Only organizers can access the dashboard.",
      403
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

  const url = new URL(request.url);
  const query = url.searchParams.get("q") ?? "";

  try {
    const data = await getOrganizerDashboardData(admin, query);
    return okResponse(data);
  } catch (err) {
    console.error("Organizer dashboard error:", err);
    return errorResponse(
      "DASHBOARD_LOAD_FAILED",
      "Could not load organizer dashboard data.",
      500
    );
  }
}
