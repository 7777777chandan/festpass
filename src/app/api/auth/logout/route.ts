import { createClient } from "@/lib/supabase/server";
import { okResponse } from "@/lib/api-response";

export async function POST() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  return okResponse({ signedOut: true });
}
