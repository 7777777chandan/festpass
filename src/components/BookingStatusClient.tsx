"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface BookingStatusClientProps {
  bookingId: string;
  initialStatus: string;
  hasFailedPayment: boolean;
}

export function BookingStatusClient({
  bookingId,
  initialStatus,
  hasFailedPayment,
}: BookingStatusClientProps) {
  const router = useRouter();
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleRecheck() {
    setChecking(true);
    setMessage(null);
    try {
      const res = await fetch("/api/payments/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId }),
      });
      const json = await res.json();
      if (json.ok) {
        setMessage(json.data?.message ?? "Status updated.");
        router.refresh();
      } else {
        setMessage(json.message ?? "Could not recheck payment.");
      }
    } catch {
      setMessage("Network error while checking payment status.");
    } finally {
      setChecking(false);
    }
  }

  const displayStatus =
    initialStatus === "held" && hasFailedPayment ? "failed" : initialStatus;

  return (
    <div className="mt-6 space-y-4 rounded-lg border border-[#17133A]/15 bg-white p-5">
      {displayStatus === "confirmed" && (
        <div className="space-y-3">
          <span className="inline-block rounded-md bg-[#137A4B]/15 px-2.5 py-1 text-xs font-bold uppercase text-[#137A4B]">
            Confirmed
          </span>
          <h2 className="text-xl font-bold text-[#17133A]">
            Your FestPass ticket is ready!
          </h2>
          <p className="text-sm text-[#17133A]/80">
            Show your QR code at the gate to check in.
          </p>
          <Link
            href="/tickets"
            className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[#137A4B] px-5 text-sm font-semibold text-white hover:bg-[#0F643D]"
          >
            View QR Ticket
          </Link>
        </div>
      )}

      {displayStatus === "held" && (
        <div className="space-y-3">
          <span className="inline-block rounded-md bg-[#FFB000]/25 px-2.5 py-1 text-xs font-bold uppercase text-[#17133A]">
            Confirming Payment
          </span>
          <h2 className="text-xl font-bold text-[#17133A]">
            Waiting for payment confirmation
          </h2>
          <p className="text-sm text-[#17133A]/80">
            If you just paid, click below to sync with Razorpay or return to
            checkout.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleRecheck}
              disabled={checking}
              className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[#3A2BD8] px-4 text-sm font-semibold text-white disabled:opacity-50"
            >
              {checking ? "Checking..." : "Recheck payment"}
            </button>
            <Link
              href={`/checkout/${bookingId}`}
              className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#17133A]/20 px-4 text-sm font-semibold text-[#17133A]"
            >
              Back to checkout
            </Link>
          </div>
        </div>
      )}

      {displayStatus === "failed" && (
        <div className="space-y-3">
          <span className="inline-block rounded-md bg-[#B42318]/15 px-2.5 py-1 text-xs font-bold uppercase text-[#B42318]">
            Payment Failed
          </span>
          <h2 className="text-xl font-bold text-[#17133A]">
            Payment did not complete
          </h2>
          <p className="text-sm text-[#17133A]/80">
            You can retry payment if your 5-minute hold is still active.
          </p>
          <Link
            href={`/checkout/${bookingId}`}
            className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[#3A2BD8] px-4 text-sm font-semibold text-white"
          >
            Retry payment
          </Link>
        </div>
      )}

      {displayStatus === "expired" && (
        <div className="space-y-3">
          <span className="inline-block rounded-md bg-[#B42318]/15 px-2.5 py-1 text-xs font-bold uppercase text-[#B42318]">
            Expired
          </span>
          <h2 className="text-xl font-bold text-[#17133A]">
            Hold expired
          </h2>
          <p className="text-sm text-[#17133A]/80">
            Your 5-minute hold timed out. If you paid right as it expired,
            click Recheck payment.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleRecheck}
              disabled={checking}
              className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#17133A]/20 px-4 text-sm font-semibold text-[#17133A] disabled:opacity-50"
            >
              {checking ? "Checking..." : "Recheck payment"}
            </button>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[#3A2BD8] px-4 text-sm font-semibold text-white"
            >
              Book again
            </Link>
          </div>
        </div>
      )}

      {(displayStatus === "refund_pending" ||
        displayStatus === "refunded" ||
        displayStatus === "refund_failed") && (
        <div className="space-y-3">
          <span className="inline-block rounded-md bg-[#FFB000]/25 px-2.5 py-1 text-xs font-bold uppercase text-[#17133A]">
            {displayStatus === "refunded"
              ? "Refunded"
              : displayStatus === "refund_failed"
              ? "Refund Needs Attention"
              : "Refunding"}
          </span>
          <h2 className="text-xl font-bold text-[#17133A]">
            {displayStatus === "refunded"
              ? "Your payment was refunded"
              : displayStatus === "refund_failed"
              ? "Automatic refund failed"
              : "Refund in progress"}
          </h2>
          <p className="text-sm text-[#17133A]/80">
            {displayStatus === "refunded"
              ? "No seat was available when the late payment arrived, so ₹199 was refunded."
              : displayStatus === "refund_failed"
              ? "Our organizers have been alerted and can retry your refund from the dashboard."
              : "No seat was available when your payment arrived. Your ₹199 refund is being processed."}
          </p>
        </div>
      )}

      {message && (
        <p className="rounded-md border border-[#17133A]/15 bg-[#F7F8FC] px-3 py-2 text-sm text-[#17133A]">
          {message}
        </p>
      )}
    </div>
  );
}
