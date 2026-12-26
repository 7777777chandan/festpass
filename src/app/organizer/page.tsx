import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUserWithRole } from "@/lib/auth";

async function OrganizerContent() {
  const user = await getCurrentUserWithRole();
  if (!user) {
    redirect("/login?next=/organizer");
  }

  if (user.role !== "organizer") {
    return (
      <div
        role="alert"
        className="mt-4 rounded-lg border border-[#B42318]/30 bg-[#B42318]/10 p-5"
      >
        <h2 className="text-lg font-semibold text-[#B42318]">
          Organizer access only
        </h2>
        <p className="mt-1 text-sm text-[#17133A]/80">
          Your account ({user.email}) has the <strong>attendee</strong> role.
          Only organizers can view the dashboard.
        </p>
        <Link
          href="/"
          className="mt-4 inline-flex min-h-[44px] items-center rounded-md bg-[#3A2BD8] px-4 text-sm font-semibold text-white"
        >
          Back to event
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-lg border border-[#17133A]/15 bg-white p-5">
      <p className="text-sm text-[#137A4B] font-semibold">
        Verified organizer: {user.email}
      </p>
      <p className="mt-2 text-sm text-[#17133A]/75">
        Seats, bookings, transactions, and refunds will be built here in Step 7.
      </p>
      <Link
        href="/organizer/check-in"
        className="mt-4 inline-flex min-h-[44px] items-center rounded-md bg-[#3A2BD8] px-4 text-sm font-semibold text-white"
      >
        Open Check-in Scanner
      </Link>
    </div>
  );
}

export default function OrganizerPage() {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight text-[#17133A]">
        Organizer Dashboard
      </h1>
      <Suspense fallback={<div className="mt-4 h-32 animate-pulse rounded-lg bg-[#17133A]/5" />}>
        <OrganizerContent />
      </Suspense>
    </main>
  );
}
