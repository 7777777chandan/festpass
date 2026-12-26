import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithRole } from "@/lib/auth";
import { getActiveEventWithSeats } from "@/lib/event";
import { SeatGrid } from "@/components/SeatGrid";
import { BookTicketButton } from "@/components/BookTicketButton";

async function EventContent() {
  const [{ event, summary }, user] = await Promise.all([
    getActiveEventWithSeats(),
    getCurrentUserWithRole(),
  ]);

  if (!event || !summary || !summary.ok) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-[#B42318]/30 bg-[#B42318]/10 p-5 text-sm font-medium text-[#B42318]"
      >
        Could not load event details. Please refresh and try again shortly.
      </div>
    );
  }

  let existingBooking: { id: string; status: string } | null = null;
  if (user) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("bookings")
      .select("id, status, hold_expires_at")
      .eq("event_id", event.id)
      .eq("user_id", user.id)
      .in("status", ["held", "confirmed"])
      .limit(1)
      .maybeSingle();

    if (data) {
      const isActiveHold =
        data.status === "held" &&
        data.hold_expires_at &&
        new Date(data.hold_expires_at).getTime() >
          new Date(summary.server_now).getTime();
      if (data.status === "confirmed" || isActiveHold) {
        existingBooking = { id: data.id, status: data.status };
      }
    }
  }

  const eventDate = new Date(event.starts_at).toLocaleString("en-IN", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-xl border-2 border-[#17133A] bg-white">
        <div className="bg-[#17133A] px-5 py-6 text-white sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-block rounded bg-[#FFB000] px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-[#17133A]">
              Limited · {event.capacity} Seats
            </span>
            <span className="text-xs font-semibold uppercase tracking-widest text-white/75">
              1 Pass Per Student
            </span>
          </div>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
            {event.name}
          </h1>
          <p className="mt-2 max-w-2xl text-base text-white/85">
            {event.description}
          </p>
        </div>

        <div className="p-5 sm:p-6">
          <dl className="grid gap-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="font-semibold text-[#17133A]/65">Venue</dt>
              <dd className="mt-0.5 font-semibold text-[#17133A]">
                {event.venue}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-[#17133A]/65">Date &amp; Time</dt>
              <dd className="mt-0.5 font-semibold text-[#17133A]">
                {eventDate}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-[#17133A]/65">Pass Price</dt>
              <dd className="mt-0.5 text-xl font-extrabold text-[#17133A]">
                ₹{Math.round(event.price_paise / 100)}
              </dd>
            </div>
          </dl>

          <div className="mt-6 border-t border-[#17133A]/10 pt-5">
            <BookTicketButton
              eventId={event.id}
              isLoggedIn={Boolean(user)}
              existingBooking={existingBooking}
              isSoldOut={summary.free_count <= 0}
            />
          </div>
        </div>
      </section>

      <SeatGrid initialSummary={summary} />
    </div>
  );
}

export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:py-8">
      <Suspense
        fallback={
          <div className="space-y-6">
            <div className="rounded-xl border border-[#17133A]/15 bg-white p-6 text-sm font-medium text-[#17133A]/70">
              Loading event details and live seat availability...
            </div>
          </div>
        }
      >
        <EventContent />
      </Suspense>
    </main>
  );
}
