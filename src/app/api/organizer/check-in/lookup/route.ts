import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/server";
import { getCurrentUserWithRole } from "@/lib/auth";
import { errorResponse, okResponse } from "@/lib/api-response";
import { checkRateLimit } from "@/lib/rate-limit";

const lookupSchema = z.object({
  q: z.string().trim().min(2, "Enter at least 2 characters.").max(200),
});

export async function GET(request: Request) {
  const user = await getCurrentUserWithRole();
  if (!user) {
    return errorResponse("UNAUTHORIZED", "Please log in.", 401);
  }
  if (user.role !== "organizer") {
    return errorResponse(
      "FORBIDDEN",
      "Only organizers can look up bookings.",
      403
    );
  }

  const allowed = await checkRateLimit(`check-in-lookup:${user.id}`, 60, 60);
  if (!allowed) {
    return errorResponse(
      "RATE_LIMITED",
      "Too many lookup requests. Please wait a minute.",
      429
    );
  }

  const url = new URL(request.url);
  const parsed = lookupSchema.safeParse({
    q: url.searchParams.get("q") ?? "",
  });
  if (!parsed.success) {
    return errorResponse(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid search query.",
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

  const q = parsed.data.q;
  const qLower = q.toLowerCase();

  const { data: profiles } = await admin
    .from("profiles")
    .select("id, email")
    .ilike("email", `%${q}%`)
    .limit(20);

  const emailById = new Map<string, string>();
  const matchedUserIds: string[] = [];
  for (const p of profiles ?? []) {
    emailById.set(p.id as string, (p.email as string | null) ?? "unknown");
    matchedUserIds.push(p.id as string);
  }

  const { data: bookings } = await admin
    .from("bookings")
    .select(
      "id, user_id, status, ticket_token, checked_in_at, created_at"
    )
    .order("created_at", { ascending: false })
    .limit(200);

  const allUserIds = Array.from(
    new Set((bookings ?? []).map((b) => b.user_id as string))
  );
  if (allUserIds.length > 0) {
    const { data: allProfiles } = await admin
      .from("profiles")
      .select("id, email")
      .in("id", allUserIds);
    for (const p of allProfiles ?? []) {
      emailById.set(p.id as string, (p.email as string | null) ?? "unknown");
    }
  }

  const matches = (bookings ?? [])
    .filter((b) => {
      const id = (b.id as string).toLowerCase();
      const token = ((b.ticket_token as string | null) ?? "").toLowerCase();
      const uid = b.user_id as string;
      const email = (emailById.get(uid) ?? "").toLowerCase();
      return (
        matchedUserIds.includes(uid) ||
        email.includes(qLower) ||
        id.includes(qLower) ||
        token.includes(qLower)
      );
    })
    .slice(0, 15)
    .map((b) => ({
      id: b.id as string,
      attendeeEmail: emailById.get(b.user_id as string) ?? "unknown",
      status: b.status as string,
      ticketToken: (b.ticket_token as string | null) ?? null,
      checkedInAt: (b.checked_in_at as string | null) ?? null,
      createdAt: b.created_at as string,
    }));

  return okResponse({ matches });
}
