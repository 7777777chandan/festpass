import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithRole } from "@/lib/auth";
import { CheckoutClient } from "@/components/CheckoutClient";

async function CheckoutContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCurrentUserWithRole();
  if (!user) {
    redirect(`/login?next=/checkout/${id}`);
  }

  const supabase = await createClient();
  const { data: booking } = await supabase
    .from("bookings")
    .select(
      "id, status, hold_expires_at, event_id, events(id, name, venue, starts_at, price_paise)"
    )
    .eq("id", id)
    .single();

  if (!booking) {
    return (
      <div className="mt-6 rounded-lg border border-[#B42318]/30 bg-[#B42318]/10 p-5">
        <h2 className="text-lg font-semibold text-[#B42318]">
          Reservation not found
        </h2>
        <p className="mt-1 text-sm text-[#17133A]/80">
          This reservation does not exist or belongs to another account.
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

  if (booking.status === "confirmed") {
    redirect("/tickets");
  }

  const eventData = Array.isArray(booking.events)
    ? booking.events[0]
    : booking.events;

  if (!eventData) {
    return null;
  }

  return (
    <CheckoutClient
      booking={{
        id: booking.id,
        status: booking.status,
        hold_expires_at: booking.hold_expires_at ?? new Date().toISOString(),
      }}
      event={eventData}
      userEmail={user.email}
      serverNow={new Date().toISOString()}
    />
  );
}

export default function CheckoutPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <main className="mx-auto w-full max-w-xl px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight text-[#17133A]">
        Complete your booking
      </h1>
      <Suspense
        fallback={
          <div className="mt-6 rounded-lg border border-[#17133A]/15 bg-white p-5 text-sm font-medium text-[#17133A]/70">
            Loading checkout details...
          </div>
        }
      >
        <CheckoutContent params={params} />
      </Suspense>
    </main>
  );
}
