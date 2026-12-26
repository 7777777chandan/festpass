"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthUser } from "@/lib/auth";

export function NavbarAuthControls({ user }: { user: AuthUser | null }) {
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  if (!user) {
    return (
      <div className="flex items-center gap-2">
        <Link
          href="/login"
          className="inline-flex min-h-[44px] items-center rounded-md px-3 text-sm font-medium text-[#17133A] hover:bg-[#17133A]/5"
        >
          Log in
        </Link>
        <Link
          href="/signup"
          className="inline-flex min-h-[44px] items-center rounded-md bg-[#3A2BD8] px-4 text-sm font-semibold text-white hover:bg-[#2F22B5]"
        >
          Sign up
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link
        href="/tickets"
        className="inline-flex min-h-[44px] items-center rounded-md px-3 text-sm font-medium text-[#17133A] hover:bg-[#17133A]/5"
      >
        My Tickets
      </Link>
      {user.role === "organizer" && (
        <>
          <Link
            href="/organizer"
            className="inline-flex min-h-[44px] items-center rounded-md px-3 text-sm font-medium text-[#3A2BD8] hover:bg-[#3A2BD8]/10"
          >
            Organizer
          </Link>
          <Link
            href="/organizer/check-in"
            className="inline-flex min-h-[44px] items-center rounded-md px-3 text-sm font-medium text-[#3A2BD8] hover:bg-[#3A2BD8]/10"
          >
            Check-in
          </Link>
        </>
      )}
      <button
        type="button"
        onClick={handleLogout}
        disabled={loggingOut}
        className="inline-flex min-h-[44px] items-center rounded-md border border-[#17133A]/20 px-3 text-sm font-medium text-[#17133A] hover:bg-[#17133A]/5 disabled:opacity-50"
      >
        {loggingOut ? "Signing out..." : "Log out"}
      </button>
    </div>
  );
}
