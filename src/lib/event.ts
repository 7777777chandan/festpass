import { createClient } from "@/lib/supabase/server";

export interface EventRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  venue: string;
  starts_at: string;
  capacity: number;
  price_paise: number;
}

export interface SeatSummary {
  ok: boolean;
  capacity: number;
  confirmed_count: number;
  held_count: number;
  free_count: number;
  server_now: string;
}

export async function getActiveEventWithSeats(): Promise<{
  event: EventRecord | null;
  summary: SeatSummary | null;
}> {
  const supabase = await createClient();

  const { data: event, error: eventError } = await supabase
    .from("events")
    .select("id, slug, name, description, venue, starts_at, capacity, price_paise")
    .eq("slug", "festpass-2026")
    .single();

  if (eventError || !event) {
    return { event: null, summary: null };
  }

  const { data: summary } = await supabase.rpc("get_event_seat_summary", {
    p_event_id: event.id,
  });

  return {
    event: event as EventRecord,
    summary: (summary as SeatSummary) ?? null,
  };
}
