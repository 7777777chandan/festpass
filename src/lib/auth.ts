import { createClient } from "@/lib/supabase/server";

export type UserRole = "attendee" | "organizer";

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
}

export async function getCurrentUserWithRole(): Promise<AuthUser | null> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return null;
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, email")
    .eq("id", user.id)
    .single();

  const role: UserRole =
    profile?.role === "organizer" ? "organizer" : "attendee";

  return {
    id: user.id,
    email: profile?.email ?? user.email ?? "",
    role,
  };
}
