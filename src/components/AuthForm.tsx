"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface AuthFormProps {
  mode: "login" | "signup";
  nextPath?: string;
}

export function AuthForm({ mode, nextPath = "/" }: AuthFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isSignup = mode === "signup";

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);
    setLoading(true);

    try {
      const endpoint = isSignup ? "/api/auth/signup" : "/api/auth/login";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.message ?? "Something went wrong. Please try again.");
        return;
      }

      if (isSignup && json.data?.needsEmailConfirmation) {
        setSuccessMessage(
          "Account created! Please check your email to confirm your address, then log in."
        );
        return;
      }

      router.push(nextPath);
      router.refresh();
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-4">
      <div>
        <label
          htmlFor="email"
          className="block text-sm font-medium text-[#17133A]"
        >
          Email address
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@college.edu"
          className="mt-1 block min-h-[44px] w-full rounded-md border border-[#17133A]/20 bg-white px-3 py-2 text-base text-[#17133A] focus:border-[#3A2BD8] focus:outline-2 focus:outline-[#3A2BD8]"
        />
      </div>

      <div>
        <label
          htmlFor="password"
          className="block text-sm font-medium text-[#17133A]"
        >
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete={isSignup ? "new-password" : "current-password"}
          required
          minLength={6}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={isSignup ? "At least 6 characters" : "Your password"}
          className="mt-1 block min-h-[44px] w-full rounded-md border border-[#17133A]/20 bg-white px-3 py-2 text-base text-[#17133A] focus:border-[#3A2BD8] focus:outline-2 focus:outline-[#3A2BD8]"
        />
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-[#B42318]/30 bg-[#B42318]/10 px-3 py-2 text-sm text-[#B42318]"
        >
          {error}
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="rounded-md border border-[#137A4B]/30 bg-[#137A4B]/10 px-3 py-2 text-sm text-[#137A4B]"
        >
          {successMessage}
        </div>
      )}

      <button
        type="submit"
        disabled={loading}
        className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-[#3A2BD8] px-4 py-2 text-base font-semibold text-white hover:bg-[#2F22B5] disabled:opacity-50"
      >
        {loading
          ? isSignup
            ? "Creating account..."
            : "Logging in..."
          : isSignup
          ? "Create attendee account"
          : "Log in"}
      </button>

      <p className="text-sm text-[#17133A]/75">
        {isSignup ? (
          <>
            Already have an account?{" "}
            <Link href="/login" className="font-semibold text-[#3A2BD8] underline">
              Log in
            </Link>
          </>
        ) : (
          <>
            New to FestPass?{" "}
            <Link href="/signup" className="font-semibold text-[#3A2BD8] underline">
              Sign up
            </Link>
          </>
        )}
      </p>
    </form>
  );
}
