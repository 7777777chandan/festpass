import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUserWithRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { getOrganizerDashboardData } from "@/lib/organizer";
import { OrganizerDashboardClient } from "@/components/OrganizerDashboardClient";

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

  const admin = createAdminClient();
  if (!admin) {
    return (
      <div
        role="alert"
        className="mt-4 rounded-lg border border-[#B42318]/30 bg-[#B42318]/10 p-5 text-sm text-[#B42318]"
      >
        Server configuration is incomplete (missing service role key).
      </div>
    );
  }

  const initialData = await getOrganizerDashboardData(admin);

  return (
    <OrganizerDashboardClient
      initialData={initialData}
      organizerEmail={user.email}
    />
  );
}

export default function OrganizerPage() {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold tracking-tight text-[#17133A]">
        Organizer Dashboard
      </h1>
      <Suspense
        fallback={
          <div className="mt-4 rounded-lg border border-[#17133A]/15 bg-white p-5 text-sm font-medium text-[#17133A]/70">
            Loading organizer dashboard...
          </div>
        }
      >
        <OrganizerContent />
      </Suspense>
    </main>
  );
}
