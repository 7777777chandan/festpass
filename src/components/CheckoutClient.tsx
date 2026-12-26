"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { HoldCountdown } from "./HoldCountdown";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, handler: () => void) => void;
    };
  }
}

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

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window !== "undefined" && window.Razorpay) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleExpire = useCallback(() => {
    setExpired(true);
  }, []);

  const priceRupees = Math.round(event.price_paise / 100);

  async function handlePay() {
    if (loading || expired) return;
    setError(null);
    setLoading(true);

    try {
      const orderRes = await fetch("/api/payments/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: booking.id }),
      });

      const orderJson = await orderRes.json();
      if (!orderRes.ok || !orderJson.ok) {
        setError(
          orderJson.message ?? "Could not start payment. Please try again."
        );
        setLoading(false);
        return;
      }

      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        setError("Could not load Razorpay checkout. Please disable ad blockers and retry.");
        setLoading(false);
        return;
      }

      const { orderId, amountPaise, currency, keyId, timeoutSeconds } =
        orderJson.data;

      const rzp = new window.Razorpay({
        key: keyId,
        amount: amountPaise,
        currency,
        name: "FestPass",
        description: event.name,
        order_id: orderId,
        timeout: timeoutSeconds,
        prefill: {
          email: userEmail,
        },
        theme: {
          color: "#3A2BD8",
        },
        modal: {
          ondismiss: () => {
            setLoading(false);
          },
        },
        handler: async (response: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const verifyRes = await fetch("/api/payments/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                bookingId: booking.id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            });

            const verifyJson = await verifyRes.json();
            if (!verifyRes.ok || !verifyJson.ok) {
              router.push(`/booking/${booking.id}`);
              return;
            }
            router.push(`/booking/${booking.id}`);
            router.refresh();
          } catch {
            router.push(`/booking/${booking.id}`);
          }
        },
      });

      rzp.on("payment.failed", () => {
        setError("Payment failed. You can retry while your hold is still active.");
        setLoading(false);
      });

      rzp.open();
    } catch {
      setError("Network error while starting payment. Please try again.");
      setLoading(false);
    }
  }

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
            onClick={handlePay}
            disabled={loading}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-[#3A2BD8] px-4 py-3 text-base font-semibold text-white hover:bg-[#2F22B5] disabled:opacity-50"
          >
            {loading ? "Opening Razorpay..." : `Pay ₹${priceRupees}`}
          </button>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-[#B42318]/30 bg-[#B42318]/10 px-3 py-2 text-sm text-[#B42318]"
            >
              {error}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
