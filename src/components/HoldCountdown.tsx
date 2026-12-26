"use client";

import { useEffect, useState } from "react";

interface HoldCountdownProps {
  holdExpiresAt: string;
  serverNow: string;
  onExpire?: () => void;
}

export function HoldCountdown({
  holdExpiresAt,
  serverNow,
  onExpire,
}: HoldCountdownProps) {
  const [secondsLeft, setSecondsLeft] = useState<number>(() => {
    const expiresMs = new Date(holdExpiresAt).getTime();
    const serverMs = new Date(serverNow).getTime();
    return Math.max(0, Math.floor((expiresMs - serverMs) / 1000));
  });

  useEffect(() => {
    const expiresMs = new Date(holdExpiresAt).getTime();
    const serverMs = new Date(serverNow).getTime();
    const clockOffsetMs = serverMs - Date.now();

    function update() {
      const estimatedServerNow = Date.now() + clockOffsetMs;
      const remaining = Math.max(
        0,
        Math.floor((expiresMs - estimatedServerNow) / 1000)
      );
      setSecondsLeft(remaining);
      if (remaining === 0 && onExpire) {
        onExpire();
      }
    }

    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [holdExpiresAt, serverNow, onExpire]);

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(
    2,
    "0"
  )}`;

  return (
    <div
      aria-live="polite"
      className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-semibold ${
        secondsLeft === 0
          ? "border-[#B42318]/40 bg-[#B42318]/10 text-[#B42318]"
          : "border-[#FFB000] bg-[#FFB000]/20 text-[#17133A]"
      }`}
    >
      <span>{secondsLeft === 0 ? "Hold expired" : "Seat held for"}</span>
      <span className="font-mono text-base tabular-nums">{formatted}</span>
    </div>
  );
}
