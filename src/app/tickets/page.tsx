import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithRole } from "@/lib/auth";

interface BookingRow {
  id: string;
  status: string;
  hold_expires_at: string | null;
  ticket_token: string | null;
  checked_in_at: string | null;
  created_at: string;
  events:
    | {
        name: string;
        venue: string;
        starts_at: string;
        price_paise: number;
      }
    | {
        name: string;
        venue: string;
        starts_at: string;
        price_paise: number;
      }[]
    | null;
}

function formatStatusLabel(status: string): string {
  switch (status) {
    case "confirmed":
      return "Confirmed";
    case "held":
      return "Held (Payment Pending)";
    case "expired":
      return "Expired";
    case "refund_pending":
      return "Refund Pending";
    case "refunded":
      return "Refunded";
    case "refund_failed":
      return "Refund Failed";
    default:
      return status;
  }
}

async function TicketsContent() {
  const user = await getCurrentUserWithRole();
  if (!user) {
    redirect("/login?next=/tickets");
  }

  const supabase = await createClient();
  const { data: bookings, error } = await supabase
    .from("bookings")
    .select(
      "id, status, hold_expires_at, ticket_token, checked_in_at, created_at, events(name, venue, starts_at, price_paise)"
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    return (
      <div
        role="alert"
        className="mt-6 rounded-lg border border-[#B42318]/30 bg-[#B42318]/10 p-5 text-sm text-[#B42318]"
      >
        Could not load your tickets right now. Please refresh and try again.
      </div>
    );
  }

  const rows = (bookings ?? []) as BookingRow[];
  if (rows.length === 0) {
    return (
      <div className="mt-6 rounded-lg border border-[#17133A]/15 bg-white p-6">
        <h2 className="text-lg font-bold text-[#17133A]">No tickets yet</h2>
        <p className="mt-1 text-sm text-[#17133A]/75">
          Reserve a seat on the event page to get your FestPass QR ticket.
        </p>
        <Link
          href="/"
          className="mt-4 inline-flex min-h-[44px] items-center rounded-md bg-[#3A2BD8] px-5 text-sm font-semibold text-white hover:bg-[#2F22B5]"
        >
          Book ticket — ₹199
        </Link>
      </div>
    );
  }

  const confirmedRows = rows.filter(
    (b) => b.status === "confirmed" && b.ticket_token
  );
  const historyRows = rows.filter((b) => b.status !== "confirmed");

  const confirmedWithQr = await Promise.all(
    confirmedRows.map(async (booking) => {
      const qrDataUrl = await QRCode.toDataURL(booking.ticket_token!, {
        color: { dark: "#000000", light: "#FFFFFF" },
        margin: 4,
        width: 240,
      });
      return { booking, qrDataUrl };
    })
  );

  return (
    <div className="mt-6 space-y-8">
      {confirmedWithQr.length > 0 && (
        <section aria-label="Confirmed QR tickets" className="space-y-4">
          {confirmedWithQr.map(({ booking, qrDataUrl }) => {
            const eventObj = Array.isArray(booking.events)
              ? booking.events[0]
              : booking.events;
            const eventDate = eventObj
              ? new Date(eventObj.starts_at).toLocaleString("en-IN", {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: "Asia/Kolkata",
                })
              : "";

            return (
              <article
                key={booking.id}
                className="overflow-hidden rounded-xl border-2 border-[#17133A] bg-white"
              >
                <div className="bg-[#17133A] px-5 py-4 text-white">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-widest text-[#FFB000]">
                      Admit One · FestPass
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-xs font-bold ${
                        booking.checked_in_at
                          ? "bg-white/15 text-white"
                          : "bg-[#137A4B] text-white"
                      }`}
                    >
                      {booking.checked_in_at ? "Checked In" : "Valid Pass"}
                    </span>
                  </div>
                  <h2 className="mt-1 text-xl font-bold">
                    {eventObj?.name ?? "FestPass 2026"}
                  </h2>
                  <p className="mt-0.5 text-sm text-white/80">
                    {eventObj?.venue} · {eventDate}
                  </p>
                </div>

                {/* Perforated torn-stub divider */}
                <div className="relative flex items-center justify-between bg-white">
                  <span className="-ml-3 h-6 w-6 rounded-full border-2 border-[#17133A] bg-[#F7F8FC]" />
                  <div className="w-full border-t-2 border-dashed border-[#17133A]/30" />
                  <span className="-mr-3 h-6 w-6 rounded-full border-2 border-[#17133A] bg-[#F7F8FC]" />
                </div>

                <div className="flex flex-col items-start gap-5 px-5 py-5 sm:flex-row sm:items-center">
                  <div className="rounded-lg border border-[#17133A]/15 bg-white p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={qrDataUrl}
                      alt={`QR code for ticket ${booking.id}`}
                      width={200}
                      height={200}
                      className="h-44 w-44"
                    />
                  </div>
                  <div className="space-y-2 text-sm">
                    <div>
                      <p className="text-xs font-semibold uppercase text-[#17133A]/60">
                        Attendee
                      </p>
                      <p className="font-medium text-[#17133A]">{user.email}</p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold uppercase text-[#17133A]/60">
                        Ticket Code (for manual check-in)
                      </p>
                      <p className="break-all font-mono text-xs text-[#17133A]">
                        {booking.ticket_token}
                      </p>
                    </div>
                    {booking.checked_in_at && (
                      <p className="rounded bg-[#17133A]/5 px-2.5 py-1.5 text-xs font-medium text-[#17133A]">
                        Used on{" "}
                        {new Date(booking.checked_in_at).toLocaleString(
                          "en-IN",
                          { timeZone: "Asia/Kolkata" }
                        )}
                      </p>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {historyRows.length > 0 && (
        <section aria-label="Booking history" className="space-y-3">
          <h2 className="text-lg font-bold text-[#17133A]">Booking History</h2>
          <div className="divide-y divide-[#17133A]/10 rounded-lg border border-[#17133A]/15 bg-white">
            {historyRows.map((booking) => {
              const eventObj = Array.isArray(booking.events)
                ? booking.events[0]
                : booking.events;
              return (
                <div
                  key={booking.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-4"
                >
                  <div>
                    <p className="font-semibold text-[#17133A]">
                      {eventObj?.name ?? "FestPass 2026"}
                    </p>
                    <p className="text-xs text-[#17133A]/65">
                      {formatStatusLabel(booking.status)} ·{" "}
                      {new Date(booking.created_at).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                      })}
                    </p>
                  </div>
                  <Link
                    href={
                      booking.status === "held"
                        ? `/checkout/${booking.id}`
                        : `/booking/${booking.id}`
                    }
                    className="inline-flex min-h-[44px] items-center rounded-md border border-[#17133A]/20 px-3 text-sm font-semibold text-[#3A2BD8] hover:bg-[#3A2BD8]/5"
                  >
                    {booking.status === "held"
                      ? "Continue payment"
                      : "View status"}
                  </Link>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

export default function TicketsPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-8">
      <h1 className="text-2xl font-bold tracking-tight text-[#17133A]">
        My Tickets
      </h1>
      <Suspense
        fallback={
          <div className="mt-6 rounded-lg border border-[#17133A]/15 bg-white p-5 text-sm font-medium text-[#17133A]/70">
            Loading your tickets...
          </div>
        }
      >
        <TicketsContent />
      </Suspense>
    </main>
  );
}
