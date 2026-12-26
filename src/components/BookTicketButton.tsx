"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface BookTicketButtonProps {
  eventId: string;
  isLoggedIn: boolean;
  existingBooking: {
    id: string;
    status: string;
  } | null;
  isSoldOut: boolean;
}

export function BookTicketButton({
  eventId,
  isLoggedIn,
  existingBooking,
  isSoldOut,
}: BookTicketButtonProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isLoggedIn) {
    return (
      <Link
        href="/login?next=/"
        className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-[#3A2BD8] px-5 py-3 text-base font-semibold text-white hover:bg-[#2F22B5] sm:w-auto"
      >
        Log in to book ticket (₹199)
      </Link>
    );
  }

  if (existingBooking?.status === "confirmed") {
    return (
      <Link
        href="/tickets"
        className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-[#137A4B] px-5 py-3 text-base font-semibold text-white hover:bg-[#0F643D] sm:w-auto"
      >
        View my confirmed ticket
      </Link>
    );
  }

  if (existingBooking?.status === "held") {
    return (
      <Link
        href={`/checkout/${existingBooking.id}`}
        className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-[#3A2BD8] px-5 py-3 text-base font-semibold text-white hover:bg-[#2F22B5] sm:w-auto"
      >
        Continue payment (held seat)
      </Link>
    );
  }

  async function handleReserve() {
    if (loading) return;
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/bookings/reserve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(
          json.message ?? "Could not reserve a seat. Please try again."
        );
        return;
      }

      const bookingId = json.data?.booking?.id;
      if (!bookingId) {
        setError("Reservation succeeded, but booking ID was missing.");
        return;
      }

      router.push(`/checkout/${bookingId}`);
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={handleReserve}
        disabled={loading || isSoldOut}
        className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-[#3A2BD8] px-6 py-3 text-base font-semibold text-white hover:bg-[#2F22B5] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
      >
        {loading
          ? "Reserving your seat..."
          : isSoldOut
          ? "Sold out right now"
          : "Book ticket — ₹199"}
      </button>

      {isSoldOut && !error && (
        <p className="text-sm text-[#17133A]/75">
          All seats are taken. Held seats may free up in a few minutes.
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-[#B42318]/30 bg-[#B42318]/10 px-3 py-2 text-sm text-[#B42318]"
        >
          {error}
        </div>
      )}
    </div>
  );
}
