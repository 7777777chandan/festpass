import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentUserWithRole } from "@/lib/auth";

async function TicketsContent() {
  const user = await getCurrentUserWithRole();
  if (!user) {
    redirect("/login?next=/tickets");
  }

  return (
    <div className="mt-4 rounded-lg border border-[#17133A]/15 bg-white p-5">
      <p className="text-sm text-[#17133A]/80">
        Signed in as <span className="font-semibold">{user.email}</span> (role:{" "}
        <span className="font-mono">{user.role}</span>).
      </p>
      <p className="mt-2 text-sm text-[#17133A]/70">
        Your QR tickets and booking history will appear here in Step 6.
      </p>
    </div>
  );
}

export default function TicketsPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight text-[#17133A]">
        My Tickets
      </h1>
      <Suspense fallback={<div className="mt-4 h-28 animate-pulse rounded-lg bg-[#17133A]/5" />}>
        <TicketsContent />
      </Suspense>
    </main>
  );
}
