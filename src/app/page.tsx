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
      <div className="rounded-lg border border-[#B42318]/30 bg-[#B42318]/10 p-5 text-[#B42318]">
        Could not load event details. Please try again shortly.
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
      <section className="rounded-lg border-2 border-[#17133A] bg-white p-5 sm:p-6">
        <p className="text-xs font-bold uppercase tracking-widest text-[#3A2BD8]">
          Annual College Fest · Limited to {event.capacity} Seats
        </p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[#17133A]">
          {event.name}
        </h1>
        <p className="mt-3 text-base text-[#17133A]/80">{event.description}</p>

        <dl className="mt-5 grid gap-3 border-t border-[#17133A]/10 pt-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="font-semibold text-[#17133A]/60">Venue</dt>
            <dd className="mt-0.5 font-medium text-[#17133A]">{event.venue}</dd>
          </div>
          <div>
            <dt className="font-semibold text-[#17133A]/60">Date & Time</dt>
            <dd className="mt-0.5 font-medium text-[#17133A]">{eventDate}</dd>
          </div>
          <div>
            <dt className="font-semibold text-[#17133A]/60">Ticket Price</dt>
            <dd className="mt-0.5 text-lg font-bold text-[#17133A]">
              ₹{Math.round(event.price_paise / 100)}{" "}
              <span className="text-xs font-normal text-[#17133A]/60">
                (1 per user)
              </span>
            </dd>
          </div>
        </dl>

        <div className="mt-6">
          <BookTicketButton
            eventId={event.id}
            isLoggedIn={Boolean(user)}
            existingBooking={existingBooking}
            isSoldOut={summary.free_count <= 0}
          />
        </div>
      </section>

      <SeatGrid initialSummary={summary} />
    </div>
  );
}

export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <Suspense
        fallback={
          <div className="space-y-6">
            <div className="h-64 animate-pulse rounded-lg bg-[#17133A]/5" />
            <div className="h-64 animate-pulse rounded-lg bg-[#17133A]/5" />
          </div>
        }
      >
        <EventContent />
      </Suspense>
    </main>
  );
}
