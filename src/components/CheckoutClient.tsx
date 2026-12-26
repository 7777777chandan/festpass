"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { HoldCountdown } from "./HoldCountdown";

interface CheckoutClientProps {
  booking: {
    id: string;
    status: string;
    hold_expires_at: string;
  };
  event: {
    id: string;
    name: string;
    venue: string;
    starts_at: string;
    price_paise: number;
  };
  userEmail: string;
  serverNow: string;
}

export function CheckoutClient({
  booking,
  event,
  userEmail,
  serverNow,
}: CheckoutClientProps) {
  const router = useRouter();
  const [expired, setExpired] = useState(() => {
    if (booking.status !== "held") return true;
    return (
      new Date(booking.hold_expires_at).getTime() <=
      new Date(serverNow).getTime()
    );
  });
  const [busyOutcome, setBusyOutcome] = useState<
    "success" | "failure" | "late" | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  const handleExpire = useCallback(() => {
    setExpired(true);
  }, []);

  const priceRupees = Math.round(event.price_paise / 100);

  async function runMockPayment(outcome: "success" | "failure" | "late") {
    if (busyOutcome) return;
    setError(null);
    setBusyOutcome(outcome);

    try {
      const res = await fetch("/api/payments/mock-complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: booking.id,
          outcome,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(
          json.message ??
            "Mock payment gateway could not process this request. Please try again."
        );
        setBusyOutcome(null);
        return;
      }

      router.push(`/booking/${booking.id}`);
      router.refresh();
    } catch {
      setError("Network error while contacting payment server. Please retry.");
      setBusyOutcome(null);
    }
  }

  return (
    <div className="mt-6 space-y-5 rounded-xl border border-[#17133A]/20 bg-white p-5">
      <div className="rounded-lg border border-[#FFB000] bg-[#FFB000]/20 px-3.5 py-2.5 text-xs font-medium text-[#17133A]">
        <strong className="font-bold uppercase tracking-wide">
          Mock Payment Page (Beeceptor Test Mode)
        </strong>
        <p className="mt-0.5 text-[#17133A]/85">
          No real money is charged. Orders are created on the server via{" "}
          <code>RAZORPAY_API_BASE</code> and confirmed via HMAC-SHA256 signed
          webhooks.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#3A2BD8]">
            Reservation Summary
          </p>
          <h2 className="mt-1 text-lg font-bold text-[#17133A]">{event.name}</h2>
          <p className="text-sm text-[#17133A]/75">{event.venue}</p>
          <p className="mt-0.5 text-xs text-[#17133A]/65">
            Account: {userEmail}
          </p>
        </div>
        <HoldCountdown
          holdExpiresAt={booking.hold_expires_at}
          serverNow={serverNow}
          onExpire={handleExpire}
        />
      </div>

      <div className="border-t border-[#17133A]/10 pt-4">
        <div className="flex items-center justify-between text-sm">
          <span className="text-[#17133A]/80">1 × Student Pass</span>
          <span className="text-base font-bold text-[#17133A]">
            ₹{priceRupees}
          </span>
        </div>
      </div>

      {expired ? (
        <div className="space-y-3">
          <div
            role="alert"
            className="rounded-md border border-[#B42318]/30 bg-[#B42318]/10 px-3 py-2 text-sm text-[#B42318]"
          >
            Your 5-minute hold has expired and the seat was released.
          </div>
          <Link
            href="/"
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-[#3A2BD8] px-4 py-2 text-base font-semibold text-white hover:bg-[#2F22B5]"
          >
            Back to event to book again
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => runMockPayment("success")}
            disabled={busyOutcome !== null}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-[#3A2BD8] px-4 py-3 text-base font-semibold text-white hover:bg-[#2F22B5] disabled:opacity-50"
          >
            {busyOutcome === "success"
              ? "Processing mock payment..."
              : `Pay ₹${priceRupees} (Simulate Success)`}
          </button>

          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => runMockPayment("failure")}
              disabled={busyOutcome !== null}
              className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#B42318]/40 bg-white px-4 text-sm font-semibold text-[#B42318] hover:bg-[#B42318]/5 disabled:opacity-50"
            >
              {busyOutcome === "failure"
                ? "Simulating failure..."
                : "Simulate Failure"}
            </button>

            <button
              type="button"
              onClick={() => runMockPayment("late")}
              disabled={busyOutcome !== null}
              className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#17133A]/25 bg-white px-4 text-sm font-semibold text-[#17133A] hover:bg-[#17133A]/5 disabled:opacity-50"
            >
              {busyOutcome === "late"
                ? "Simulating late..."
                : "Simulate Late Payment"}
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-[#B42318]/30 bg-[#B42318]/10 px-3 py-2 text-sm font-medium text-[#B42318]"
            >
              {error}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
