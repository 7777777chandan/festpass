"use client";

import { useEffect, useState } from "react";
import type { SeatSummary } from "@/lib/event";

interface SeatGridProps {
  initialSummary: SeatSummary;
}

export function SeatGrid({ initialSummary }: SeatGridProps) {
  const [summary, setSummary] = useState<SeatSummary>(initialSummary);

  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const res = await fetch("/api/event", { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        if (json.ok && json.data?.summary) {
          setSummary(json.data.summary);
        }
      } catch {
        // Ignore transient polling errors
      }
    }, 10000);

    return () => clearInterval(timer);
  }, []);

  const capacity = summary.capacity || 100;
  const confirmed = Math.min(capacity, Math.max(0, summary.confirmed_count));
  const held = Math.min(capacity - confirmed, Math.max(0, summary.held_count));
  const free = Math.max(0, capacity - confirmed - held);

  const cells = Array.from({ length: capacity }, (_, index) => {
    if (index < confirmed) return "confirmed";
    if (index < confirmed + held) return "held";
    return "free";
  });

  return (
    <section
      aria-label="Live seat availability"
      className="rounded-xl border border-[#17133A]/20 bg-white p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold text-[#17133A]">
          Live Seat Grid (Display Only)
        </h2>
        <p className="text-sm font-medium text-[#17133A]/85">
          <span className="font-bold text-[#137A4B]">{free} free</span>
          {" · "}
          <span>{held} held</span>
          {" · "}
          <span>{confirmed} booked</span>
          <span className="text-[#17133A]/65"> ({capacity} total)</span>
        </p>
      </div>

      <div
        role="img"
        aria-label={`${free} seats free, ${held} seats held, ${confirmed} seats booked out of ${capacity}`}
        className="mt-4 grid grid-cols-10 gap-1 sm:gap-2"
      >
        {cells.map((state, idx) => {
          if (state === "confirmed") {
            return (
              <div
                key={idx}
                title={`Seat ${idx + 1}: Booked`}
                className="flex aspect-square items-center justify-center rounded-[3px] border border-[#17133A] bg-[#17133A]"
              >
                <span className="h-[2px] w-2.5 rotate-45 bg-white/80" />
              </div>
            );
          }
          if (state === "held") {
            return (
              <div
                key={idx}
                title={`Seat ${idx + 1}: Held (5 min)`}
                className="flex aspect-square items-center justify-center rounded-[3px] border-2 border-dashed border-[#17133A] bg-[#FFB000]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#17133A]" />
              </div>
            );
          }
          return (
            <div
              key={idx}
              title={`Seat ${idx + 1}: Free`}
              className="aspect-square rounded-[3px] border border-[#17133A]/35 bg-white"
            />
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-4 text-xs font-medium text-[#17133A]/85">
        <div className="flex items-center gap-1.5">
          <span className="inline-block h-4 w-4 rounded-[2px] border border-[#17133A]/35 bg-white" />
          <span>Free</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-flex h-4 w-4 items-center justify-center rounded-[2px] border-2 border-dashed border-[#17133A] bg-[#FFB000]">
            <span className="h-1 w-1 rounded-full bg-[#17133A]" />
          </span>
          <span>Held (5 min)</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-flex h-4 w-4 items-center justify-center rounded-[2px] border border-[#17133A] bg-[#17133A]">
            <span className="h-[1.5px] w-2 rotate-45 bg-white/85" />
          </span>
          <span>Booked</span>
        </div>
      </div>
    </section>
  );
}
