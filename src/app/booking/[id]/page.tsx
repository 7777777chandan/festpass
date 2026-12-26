import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithRole } from "@/lib/auth";
import { BookingStatusClient } from "@/components/BookingStatusClient";

async function BookingStatusContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCurrentUserWithRole();
  if (!user) {
    redirect(`/login?next=/booking/${id}`);
  }

  const supabase = await createClient();
  const { data: booking } = await supabase
    .from("bookings")
    .select("id, status")
    .eq("id", id)
    .single();

  if (!booking) {
    return (
      <div className="mt-6 rounded-lg border border-[#B42318]/30 bg-[#B42318]/10 p-5">
        <h2 className="text-lg font-semibold text-[#B42318]">
          Booking not found
        </h2>
        <Link
          href="/"
          className="mt-4 inline-flex min-h-[44px] items-center rounded-md bg-[#3A2BD8] px-4 text-sm font-semibold text-white"
        >
          Back to event
        </Link>
      </div>
    );
  }

  const { data: payments } = await supabase
    .from("payments")
    .select("status")
    .eq("booking_id", booking.id);

  const hasFailedPayment = Boolean(
    payments?.some((p) => p.status === "failed")
  );

  return (
    <BookingStatusClient
      bookingId={booking.id}
      initialStatus={booking.status}
      hasFailedPayment={hasFailedPayment}
    />
  );
}

export default function BookingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <main className="mx-auto w-full max-w-xl px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight text-[#17133A]">
        Booking Status
      </h1>
      <Suspense
        fallback={
          <div className="mt-6 rounded-lg border border-[#17133A]/15 bg-white p-5 text-sm font-medium text-[#17133A]/70">
            Loading booking status...
          </div>
        }
      >
        <BookingStatusContent params={params} />
      </Suspense>
    </main>
  );
}
