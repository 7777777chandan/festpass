import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUserWithRole } from "@/lib/auth";
import { CheckInClient } from "@/components/CheckInClient";

async function CheckInContent() {
  const user = await getCurrentUserWithRole();
  if (!user) {
    redirect("/login?next=/organizer/check-in");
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
          Only organizers can scan and check in tickets.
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

  return <CheckInClient organizerEmail={user.email} />;
}

export default function OrganizerCheckInPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-8">
      <h1 className="text-2xl font-bold tracking-tight text-[#17133A]">
        Ticket Check-in
      </h1>
      <Suspense
        fallback={
          <div className="mt-4 rounded-lg border border-[#17133A]/15 bg-white p-5 text-sm font-medium text-[#17133A]/70">
            Loading ticket scanner...
          </div>
        }
      >
        <CheckInContent />
      </Suspense>
    </main>
  );
}
