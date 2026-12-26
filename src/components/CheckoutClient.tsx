"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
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
  serverNow: string;
}

export function CheckoutClient({
  booking,
  event,
  serverNow,
}: CheckoutClientProps) {
  const [expired, setExpired] = useState(() => {
    if (booking.status !== "held") return true;
    return (
      new Date(booking.hold_expires_at).getTime() <=
      new Date(serverNow).getTime()
    );
  });
  const [notice, setNotice] = useState<string | null>(null);

  const handleExpire = useCallback(() => {
    setExpired(true);
  }, []);

  const priceRupees = Math.round(event.price_paise / 100);

  return (
    <div className="mt-6 space-y-5 rounded-lg border border-[#17133A]/15 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#3A2BD8]">
            Reservation Summary
          </p>
          <h2 className="mt-1 text-lg font-bold text-[#17133A]">{event.name}</h2>
          <p className="text-sm text-[#17133A]/75">{event.venue}</p>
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
          <span className="font-bold text-[#17133A]">₹{priceRupees}</span>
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
            onClick={() =>
              setNotice(
                "Razorpay Test Mode checkout will be connected in Step 5."
              )
            }
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-[#3A2BD8] px-4 py-3 text-base font-semibold text-white hover:bg-[#2F22B5]"
          >
            Pay ₹{priceRupees}
          </button>
          {notice && (
            <p className="rounded-md border border-[#3A2BD8]/20 bg-[#3A2BD8]/5 px-3 py-2 text-sm text-[#17133A]">
              {notice}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
