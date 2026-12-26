import type { SupabaseClient } from "@supabase/supabase-js";
import type { SeatSummary } from "@/lib/event";

export interface OrganizerBookingRow {
  id: string;
  event_id: string;
  user_id: string;
  attendee_email: string;
  status: string;
  hold_expires_at: string | null;
  razorpay_order_id: string | null;
  ticket_token: string | null;
  checked_in_at: string | null;
  checked_in_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrganizerPaymentRow {
  razorpay_payment_id: string;
  booking_id: string;
  razorpay_order_id: string | null;
  attendee_email: string;
  amount_paise: number;
  currency: string;
  status: string;
  refund_id: string | null;
  refund_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrganizerCheckInLogRow {
  id: string;
  booking_id: string | null;
  organizer_id: string;
  organizer_email: string;
  token_attempted: string | null;
  result: string;
  created_at: string;
}

export interface OrganizerDashboardData {
  event: {
    id: string;
    name: string;
    venue: string;
    starts_at: string;
    capacity: number;
    price_paise: number;
  } | null;
  summary: SeatSummary | null;
  counts: {
    checkedInCount: number;
    totalBookings: number;
    capturedCount: number;
    capturedRevenuePaise: number;
    refundPendingCount: number;
    refundedCount: number;
    refundFailedCount: number;
  };
  bookings: OrganizerBookingRow[];
  payments: OrganizerPaymentRow[];
  checkInLogs: OrganizerCheckInLogRow[];
}

export async function getOrganizerDashboardData(
  admin: SupabaseClient,
  searchQuery = ""
): Promise<OrganizerDashboardData> {
  const { data: event } = await admin
    .from("events")
    .select("id, name, venue, starts_at, capacity, price_paise")
    .eq("slug", "festpass-2026")
    .single();

  if (!event) {
    return {
      event: null,
      summary: null,
      counts: {
        checkedInCount: 0,
        totalBookings: 0,
        capturedCount: 0,
        capturedRevenuePaise: 0,
        refundPendingCount: 0,
        refundedCount: 0,
        refundFailedCount: 0,
      },
      bookings: [],
      payments: [],
      checkInLogs: [],
    };
  }

  const [summaryRes, bookingsRes, paymentsRes, profilesRes, logsRes] =
    await Promise.all([
      admin.rpc("get_event_seat_summary", { p_event_id: event.id }),
      admin
        .from("bookings")
        .select(
          "id, event_id, user_id, status, hold_expires_at, razorpay_order_id, ticket_token, checked_in_at, checked_in_by, created_at, updated_at"
        )
        .eq("event_id", event.id)
        .order("created_at", { ascending: false }),
      admin
        .from("payments")
        .select(
          "razorpay_payment_id, booking_id, razorpay_order_id, amount_paise, currency, status, refund_id, refund_error, created_at, updated_at"
        )
        .order("created_at", { ascending: false }),
      admin.from("profiles").select("id, email"),
      admin
        .from("check_in_logs")
        .select("id, booking_id, organizer_id, token_attempted, result, created_at")
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

  const emailByUserId = new Map<string, string>();
  for (const p of profilesRes.data ?? []) {
    emailByUserId.set(p.id as string, (p.email as string | null) ?? "unknown");
  }

  const allBookings: OrganizerBookingRow[] = (bookingsRes.data ?? []).map((b) => ({
    id: b.id as string,
    event_id: b.event_id as string,
    user_id: b.user_id as string,
    attendee_email: emailByUserId.get(b.user_id as string) ?? "unknown",
    status: b.status as string,
    hold_expires_at: (b.hold_expires_at as string | null) ?? null,
    razorpay_order_id: (b.razorpay_order_id as string | null) ?? null,
    ticket_token: (b.ticket_token as string | null) ?? null,
    checked_in_at: (b.checked_in_at as string | null) ?? null,
    checked_in_by: (b.checked_in_by as string | null) ?? null,
    created_at: b.created_at as string,
    updated_at: b.updated_at as string,
  }));

  const bookingById = new Map<string, OrganizerBookingRow>();
  for (const b of allBookings) {
    bookingById.set(b.id, b);
  }

  const allPayments: OrganizerPaymentRow[] = (paymentsRes.data ?? []).map((p) => {
    const booking = bookingById.get(p.booking_id as string);
    return {
      razorpay_payment_id: p.razorpay_payment_id as string,
      booking_id: p.booking_id as string,
      razorpay_order_id: (p.razorpay_order_id as string | null) ?? null,
      attendee_email: booking?.attendee_email ?? "unknown",
      amount_paise: p.amount_paise as number,
      currency: p.currency as string,
      status: p.status as string,
      refund_id: (p.refund_id as string | null) ?? null,
      refund_error: (p.refund_error as string | null) ?? null,
      created_at: p.created_at as string,
      updated_at: p.updated_at as string,
    };
  });

  const checkInLogs: OrganizerCheckInLogRow[] = (logsRes.data ?? []).map((l) => ({
    id: l.id as string,
    booking_id: (l.booking_id as string | null) ?? null,
    organizer_id: l.organizer_id as string,
    organizer_email: emailByUserId.get(l.organizer_id as string) ?? "organizer",
    token_attempted: (l.token_attempted as string | null) ?? null,
    result: l.result as string,
    created_at: l.created_at as string,
  }));

  const checkedInCount = allBookings.filter(
    (b) => b.status === "confirmed" && b.checked_in_at !== null
  ).length;
  const capturedPayments = allPayments.filter((p) => p.status === "captured");
  const capturedRevenuePaise = capturedPayments.reduce(
    (sum, p) => sum + p.amount_paise,
    0
  );

  const counts = {
    checkedInCount,
    totalBookings: allBookings.length,
    capturedCount: capturedPayments.length,
    capturedRevenuePaise,
    refundPendingCount: allPayments.filter((p) => p.status === "refund_pending")
      .length,
    refundedCount: allPayments.filter((p) => p.status === "refunded").length,
    refundFailedCount: allPayments.filter((p) => p.status === "refund_failed")
      .length,
  };

  const q = searchQuery.trim().toLowerCase();
  const filteredBookings = q
    ? allBookings.filter(
        (b) =>
          b.id.toLowerCase().includes(q) ||
          b.attendee_email.toLowerCase().includes(q) ||
          b.status.toLowerCase().includes(q) ||
          (b.razorpay_order_id?.toLowerCase().includes(q) ?? false) ||
          (b.ticket_token?.toLowerCase().includes(q) ?? false)
      )
    : allBookings;

  const filteredPayments = q
    ? allPayments.filter(
        (p) =>
          p.razorpay_payment_id.toLowerCase().includes(q) ||
          p.booking_id.toLowerCase().includes(q) ||
          p.attendee_email.toLowerCase().includes(q) ||
          p.status.toLowerCase().includes(q) ||
          (p.razorpay_order_id?.toLowerCase().includes(q) ?? false) ||
          (p.refund_id?.toLowerCase().includes(q) ?? false)
      )
    : allPayments;

  return {
    event,
    summary: (summaryRes.data as SeatSummary | null) ?? null,
    counts,
    bookings: filteredBookings,
    payments: filteredPayments,
    checkInLogs,
  };
}
