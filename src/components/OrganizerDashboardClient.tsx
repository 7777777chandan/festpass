"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { OrganizerDashboardData } from "@/lib/organizer";

interface OrganizerDashboardClientProps {
  initialData: OrganizerDashboardData;
  organizerEmail: string;
}

function formatIst(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
}

function formatRupees(paise: number): string {
  return `₹${(paise / 100).toLocaleString("en-IN")}`;
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case "confirmed":
    case "captured":
    case "admitted":
    case "refunded":
      return "bg-[#137A4B]/10 text-[#137A4B] border-[#137A4B]/30";
    case "held":
    case "refund_pending":
    case "already_used":
      return "bg-[#FFB000]/20 text-[#17133A] border-[#FFB000]/60";
    case "refund_failed":
    case "failed":
    case "invalid":
      return "bg-[#B42318]/10 text-[#B42318] border-[#B42318]/30";
    default:
      return "bg-[#17133A]/5 text-[#17133A]/75 border-[#17133A]/20";
  }
}

export function OrganizerDashboardClient({
  initialData,
  organizerEmail,
}: OrganizerDashboardClientProps) {
  const [data, setData] = useState<OrganizerDashboardData>(initialData);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<"bookings" | "payments" | "logs">("bookings");
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const q = search.trim().toLowerCase();

  const filteredBookings = useMemo(() => {
    if (!q) return data.bookings;
    return data.bookings.filter(
      (b) =>
        b.id.toLowerCase().includes(q) ||
        b.attendee_email.toLowerCase().includes(q) ||
        b.status.toLowerCase().includes(q) ||
        (b.razorpay_order_id?.toLowerCase().includes(q) ?? false) ||
        (b.ticket_token?.toLowerCase().includes(q) ?? false)
    );
  }, [data.bookings, q]);

  const filteredPayments = useMemo(() => {
    if (!q) return data.payments;
    return data.payments.filter(
      (p) =>
        p.razorpay_payment_id.toLowerCase().includes(q) ||
        p.booking_id.toLowerCase().includes(q) ||
        p.attendee_email.toLowerCase().includes(q) ||
        p.status.toLowerCase().includes(q) ||
        (p.razorpay_order_id?.toLowerCase().includes(q) ?? false) ||
        (p.refund_id?.toLowerCase().includes(q) ?? false)
    );
  }, [data.payments, q]);

  async function refreshDashboard() {
    setRefreshing(true);
    setBanner(null);
    try {
      const res = await fetch("/api/organizer/dashboard", {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setBanner({
          type: "error",
          text: json.message ?? "Could not refresh dashboard.",
        });
        return;
      }
      setData(json.data as OrganizerDashboardData);
    } catch {
      setBanner({
        type: "error",
        text: "Network error while refreshing dashboard.",
      });
    } finally {
      setRefreshing(false);
    }
  }

  async function handleRecheckPayment(bookingId: string) {
    setBusyId(bookingId);
    setBanner(null);
    try {
      const res = await fetch("/api/payments/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setBanner({
          type: "error",
          text: json.message ?? "Could not recheck payment.",
        });
        return;
      }
      setBanner({
        type: "success",
        text: `${json.data.message} (Status: ${json.data.status})`,
      });
      await refreshDashboard();
    } catch {
      setBanner({
        type: "error",
        text: "Network error while rechecking payment.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleRetryRefund(paymentId: string) {
    setBusyId(paymentId);
    setBanner(null);
    try {
      const res = await fetch("/api/organizer/refunds/retry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentId }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setBanner({
          type: "error",
          text: json.message ?? "Refund retry failed.",
        });
        await refreshDashboard();
        return;
      }
      setBanner({
        type: "success",
        text: `Refund processed for ${paymentId} (Refund ID: ${json.data.refundId ?? "recorded"}).`,
      });
      await refreshDashboard();
    } catch {
      setBanner({
        type: "error",
        text: "Network error while retrying refund.",
      });
    } finally {
      setBusyId(null);
    }
  }

  const summary = data.summary;

  return (
    <div className="mt-4 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#17133A]/15 bg-white p-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#137A4B]">
            Organizer: {organizerEmail}
          </p>
          <p className="text-sm text-[#17133A]/75">
            {data.event?.name ?? "FestPass 2026"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={refreshDashboard}
            disabled={refreshing}
            className="inline-flex min-h-[44px] items-center rounded-md border border-[#17133A]/20 bg-white px-4 text-sm font-semibold text-[#17133A] hover:bg-[#17133A]/5 disabled:opacity-50"
          >
            {refreshing ? "Refreshing..." : "Refresh"}
          </button>
          <Link
            href="/organizer/check-in"
            className="inline-flex min-h-[44px] items-center rounded-md bg-[#3A2BD8] px-4 text-sm font-semibold text-white hover:bg-[#2F22B5]"
          >
            Open Check-in Scanner
          </Link>
        </div>
      </div>

      {banner && (
        <div
          role={banner.type === "error" ? "alert" : "status"}
          className={`rounded-lg border p-4 text-sm font-medium ${
            banner.type === "error"
              ? "border-[#B42318]/30 bg-[#B42318]/10 text-[#B42318]"
              : "border-[#137A4B]/30 bg-[#137A4B]/10 text-[#137A4B]"
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Summary metrics */}
      <section
        aria-label="Event summary counts"
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <div className="rounded-lg border border-[#17133A]/15 bg-white p-4">
          <p className="text-xs font-semibold uppercase text-[#17133A]/60">
            Confirmed Seats
          </p>
          <p className="mt-1 text-2xl font-bold text-[#17133A]">
            {summary?.confirmed_count ?? 0}
            <span className="text-sm font-normal text-[#17133A]/60">
              /{summary?.capacity ?? 100}
            </span>
          </p>
          <p className="mt-1 text-xs text-[#17133A]/70">
            {summary?.held_count ?? 0} held · {summary?.free_count ?? 100} free
          </p>
        </div>

        <div className="rounded-lg border border-[#17133A]/15 bg-white p-4">
          <p className="text-xs font-semibold uppercase text-[#17133A]/60">
            Checked In
          </p>
          <p className="mt-1 text-2xl font-bold text-[#137A4B]">
            {data.counts.checkedInCount}
          </p>
          <p className="mt-1 text-xs text-[#17133A]/70">
            of {summary?.confirmed_count ?? 0} confirmed
          </p>
        </div>

        <div className="rounded-lg border border-[#17133A]/15 bg-white p-4">
          <p className="text-xs font-semibold uppercase text-[#17133A]/60">
            Captured Revenue
          </p>
          <p className="mt-1 text-2xl font-bold text-[#17133A]">
            {formatRupees(data.counts.capturedRevenuePaise)}
          </p>
          <p className="mt-1 text-xs text-[#17133A]/70">
            {data.counts.capturedCount} payments
          </p>
        </div>

        <div className="rounded-lg border border-[#17133A]/15 bg-white p-4">
          <p className="text-xs font-semibold uppercase text-[#17133A]/60">
            Refunds
          </p>
          <p className="mt-1 text-2xl font-bold text-[#17133A]">
            {data.counts.refundedCount}
            <span className="text-sm font-normal text-[#17133A]/60"> done</span>
          </p>
          <p className="mt-1 text-xs text-[#B42318]">
            {data.counts.refundPendingCount} pending ·{" "}
            {data.counts.refundFailedCount} failed
          </p>
        </div>
      </section>

      {/* Search */}
      <div>
        <label
          htmlFor="organizer-search"
          className="block text-sm font-semibold text-[#17133A]"
        >
          Search bookings &amp; transactions
        </label>
        <input
          id="organizer-search"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Email, booking ID, order ID, payment ID, or status..."
          className="mt-1.5 min-h-[44px] w-full rounded-md border border-[#17133A]/25 bg-white px-3 text-sm text-[#17133A] placeholder:text-[#17133A]/45 focus:border-[#3A2BD8] focus:outline-2 focus:outline-[#3A2BD8]"
        />
      </div>

      {/* Section tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#17133A]/15 pb-3">
        <button
          type="button"
          onClick={() => setTab("bookings")}
          className={`min-h-[44px] rounded-md px-4 text-sm font-semibold ${
            tab === "bookings"
              ? "bg-[#17133A] text-white"
              : "border border-[#17133A]/20 bg-white text-[#17133A]"
          }`}
        >
          Bookings ({filteredBookings.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("payments")}
          className={`min-h-[44px] rounded-md px-4 text-sm font-semibold ${
            tab === "payments"
              ? "bg-[#17133A] text-white"
              : "border border-[#17133A]/20 bg-white text-[#17133A]"
          }`}
        >
          Transactions &amp; Refunds ({filteredPayments.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("logs")}
          className={`min-h-[44px] rounded-md px-4 text-sm font-semibold ${
            tab === "logs"
              ? "bg-[#17133A] text-white"
              : "border border-[#17133A]/20 bg-white text-[#17133A]"
          }`}
        >
          Check-in Logs ({data.checkInLogs.length})
        </button>
      </div>

      {/* Bookings list */}
      {tab === "bookings" && (
        <section aria-label="Bookings list" className="space-y-3">
          {filteredBookings.length === 0 ? (
            <div className="rounded-lg border border-[#17133A]/15 bg-white p-6 text-sm text-[#17133A]/70">
              No bookings match your search.
            </div>
          ) : (
            filteredBookings.map((b) => (
              <div
                key={b.id}
                className="flex flex-col justify-between gap-3 rounded-lg border border-[#17133A]/15 bg-white p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-semibold text-[#17133A]">
                      {b.attendee_email}
                    </span>
                    <span
                      className={`rounded border px-2 py-0.5 text-xs font-bold ${statusBadgeClass(
                        b.status
                      )}`}
                    >
                      {b.status}
                    </span>
                    {b.checked_in_at && (
                      <span className="rounded border border-[#137A4B]/30 bg-[#137A4B]/10 px-2 py-0.5 text-xs font-bold text-[#137A4B]">
                        Checked in {formatIst(b.checked_in_at)}
                      </span>
                    )}
                  </div>
                  <p className="break-all font-mono text-xs text-[#17133A]/65">
                    Booking: {b.id}
                    {b.razorpay_order_id ? ` · Order: ${b.razorpay_order_id}` : ""}
                  </p>
                  <p className="text-xs text-[#17133A]/65">
                    Created: {formatIst(b.created_at)}
                    {b.status === "held" && b.hold_expires_at
                      ? ` · Hold expires: ${formatIst(b.hold_expires_at)}`
                      : ""}
                  </p>
                </div>

                {b.razorpay_order_id && b.status !== "confirmed" && (
                  <button
                    type="button"
                    onClick={() => handleRecheckPayment(b.id)}
                    disabled={busyId === b.id}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-md border border-[#3A2BD8] px-4 text-sm font-semibold text-[#3A2BD8] hover:bg-[#3A2BD8]/5 disabled:opacity-50"
                  >
                    {busyId === b.id ? "Checking..." : "Recheck payment"}
                  </button>
                )}
              </div>
            ))
          )}
        </section>
      )}

      {/* Payments & Refunds list */}
      {tab === "payments" && (
        <section aria-label="Transactions and refunds" className="space-y-3">
          {filteredPayments.length === 0 ? (
            <div className="rounded-lg border border-[#17133A]/15 bg-white p-6 text-sm text-[#17133A]/70">
              No transactions match your search.
            </div>
          ) : (
            filteredPayments.map((p) => (
              <div
                key={p.razorpay_payment_id}
                className="flex flex-col justify-between gap-3 rounded-lg border border-[#17133A]/15 bg-white p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#17133A]">
                      {formatRupees(p.amount_paise)} · {p.attendee_email}
                    </span>
                    <span
                      className={`rounded border px-2 py-0.5 text-xs font-bold ${statusBadgeClass(
                        p.status
                      )}`}
                    >
                      {p.status}
                    </span>
                  </div>
                  <p className="break-all font-mono text-xs text-[#17133A]/65">
                    Payment: {p.razorpay_payment_id} · Booking: {p.booking_id}
                  </p>
                  {p.refund_id && (
                    <p className="font-mono text-xs text-[#137A4B]">
                      Refund ID: {p.refund_id}
                    </p>
                  )}
                  {p.refund_error && (
                    <p className="text-xs font-medium text-[#B42318]">
                      Refund error: {p.refund_error}
                    </p>
                  )}
                  <p className="text-xs text-[#17133A]/65">
                    Recorded: {formatIst(p.created_at)}
                  </p>
                </div>

                {(p.status === "refund_pending" ||
                  p.status === "refund_failed") && (
                  <button
                    type="button"
                    onClick={() => handleRetryRefund(p.razorpay_payment_id)}
                    disabled={busyId === p.razorpay_payment_id}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-md bg-[#3A2BD8] px-4 text-sm font-semibold text-white hover:bg-[#2F22B5] disabled:opacity-50"
                  >
                    {busyId === p.razorpay_payment_id
                      ? "Refunding..."
                      : "Retry refund"}
                  </button>
                )}
              </div>
            ))
          )}
        </section>
      )}

      {/* Check-in logs */}
      {tab === "logs" && (
        <section aria-label="Recent check-in logs" className="space-y-2">
          {data.checkInLogs.length === 0 ? (
            <div className="rounded-lg border border-[#17133A]/15 bg-white p-6 text-sm text-[#17133A]/70">
              No check-in attempts recorded yet.
            </div>
          ) : (
            data.checkInLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#17133A]/15 bg-white p-3 text-sm"
              >
                <div className="min-w-0">
                  <span
                    className={`inline-block rounded border px-2 py-0.5 text-xs font-bold ${statusBadgeClass(
                      log.result
                    )}`}
                  >
                    {log.result}
                  </span>
                  <span className="ml-2 font-mono text-xs text-[#17133A]/70">
                    {log.token_attempted
                      ? `${log.token_attempted.slice(0, 12)}...`
                      : "—"}
                  </span>
                </div>
                <p className="text-xs text-[#17133A]/65">
                  By {log.organizer_email} · {formatIst(log.created_at)}
                </p>
              </div>
            ))
          )}
        </section>
      )}
    </div>
  );
}
