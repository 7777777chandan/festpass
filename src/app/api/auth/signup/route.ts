import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { errorResponse, okResponse } from "@/lib/api-response";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const signupSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address."),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters long.")
    .max(128, "Password is too long."),
});

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const allowed = await checkRateLimit(`signup:${ip}`, 10, 60);
  if (!allowed) {
    return errorResponse(
      "RATE_LIMITED",
      "Too many signup attempts. Please wait a minute and try again.",
      429
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_JSON", "Invalid request body.", 400);
  }

  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid email or password.",
      400
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    return errorResponse(
      "SIGNUP_FAILED",
      error.message || "Could not create your account. Please try again.",
      400
    );
  }

  return okResponse(
    {
      user: data.user ? { id: data.user.id, email: data.user.email } : null,
      needsEmailConfirmation: !data.session,
    },
    201
  );
}
