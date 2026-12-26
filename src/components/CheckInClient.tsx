"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import jsQR from "jsqr";

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot() {
  return navigator.onLine;
}

function getOnlineServerSnapshot() {
  return true;
}

interface CheckInClientProps {
  organizerEmail: string;
}

type CheckInOutcome =
  | {
      kind: "admitted";
      bookingId: string | null;
      checkedInAt: string | null;
      attendeeEmail: string | null;
    }
  | {
      kind: "already_used";
      bookingId: string | null;
      checkedInAt: string | null;
      attendeeEmail: string | null;
    }
  | {
      kind: "invalid";
    }
  | {
      kind: "not_verified";
      reason: string;
    };

interface LookupMatch {
  id: string;
  attendeeEmail: string;
  status: string;
  ticketToken: string | null;
  checkedInAt: string | null;
  createdAt: string;
}

function formatIst(iso: string | null): string {
  if (!iso) return "unknown time";
  return new Date(iso).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: "Asia/Kolkata",
  });
}

export function CheckInClient({ organizerEmail }: CheckInClientProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scanLockRef = useRef(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const isOnline = useSyncExternalStore(
    subscribeOnline,
    getOnlineSnapshot,
    getOnlineServerSnapshot
  );

  const [manualToken, setManualToken] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [outcome, setOutcome] = useState<CheckInOutcome | null>(null);

  const [lookupQuery, setLookupQuery] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResults, setLookupResults] = useState<LookupMatch[] | null>(
    null
  );

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const verifyToken = useCallback(async (token: string) => {
    const trimmed = token.trim();
    if (!trimmed) return;

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setOutcome({
        kind: "not_verified",
        reason:
          "You are offline. Ticket cannot be verified without a live server connection. Do not admit until online.",
      });
      return;
    }

    setVerifying(true);
    setOutcome(null);
    try {
      const res = await fetch("/api/organizer/check-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: trimmed }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        setOutcome({
          kind: "not_verified",
          reason:
            json.message ??
            "Server could not verify this ticket. Please try again.",
        });
        return;
      }

      const data = json.data as {
        result: "admitted" | "already_used" | "invalid";
        bookingId: string | null;
        checkedInAt: string | null;
        attendeeEmail: string | null;
      };

      if (data.result === "admitted") {
        setOutcome({
          kind: "admitted",
          bookingId: data.bookingId,
          checkedInAt: data.checkedInAt,
          attendeeEmail: data.attendeeEmail,
        });
      } else if (data.result === "already_used") {
        setOutcome({
          kind: "already_used",
          bookingId: data.bookingId,
          checkedInAt: data.checkedInAt,
          attendeeEmail: data.attendeeEmail,
        });
      } else {
        setOutcome({ kind: "invalid" });
      }
    } catch {
      setOutcome({
        kind: "not_verified",
        reason:
          "Network error or offline. Ticket is NOT verified — do not admit until checked online.",
      });
    } finally {
      setVerifying(false);
    }
  }, []);

  useEffect(() => {
    if (!cameraActive) return;

    let cancelled = false;
    function tick() {
      if (cancelled) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (
        video &&
        canvas &&
        streamRef.current &&
        video.readyState === video.HAVE_ENOUGH_DATA &&
        !scanLockRef.current
      ) {
        const width = video.videoWidth;
        const height = video.videoHeight;
        if (width > 0 && height > 0) {
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, width, height);
            const imageData = ctx.getImageData(0, 0, width, height);
            const decoded = jsQR(imageData.data, width, height, {
              inversionAttempts: "dontInvert",
            });
            if (decoded?.data) {
              scanLockRef.current = true;
              setManualToken(decoded.data);
              void verifyToken(decoded.data).finally(() => {
                setTimeout(() => {
                  scanLockRef.current = false;
                }, 2500);
              });
            }
          }
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    }

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [cameraActive, verifyToken]);

  async function startCamera() {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Camera access is not supported in this browser. Use manual ticket entry or lookup below."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      scanLockRef.current = false;
      setCameraActive(true);
    } catch {
      setCameraError(
        "Could not access camera. Allow camera permission or use manual ticket entry below."
      );
      stopCamera();
    }
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    await verifyToken(manualToken);
  }

  async function handleLookupSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = lookupQuery.trim();
    if (q.length < 2) {
      setLookupError("Enter at least 2 characters (email or booking ID).");
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setLookupError("Offline: cannot look up attendees without internet.");
      return;
    }

    setLookingUp(true);
    setLookupError(null);
    try {
      const res = await fetch(
        `/api/organizer/check-in/lookup?q=${encodeURIComponent(q)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setLookupError(json.message ?? "Lookup failed.");
        return;
      }
      setLookupResults(json.data.matches as LookupMatch[]);
    } catch {
      setLookupError("Network error while searching bookings.");
    } finally {
      setLookingUp(false);
    }
  }

  return (
    <div className="mt-4 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#17133A]/15 bg-white p-4">
        <p className="text-xs font-semibold text-[#137A4B]">
          Scanner signed in: {organizerEmail}
        </p>
        <Link
          href="/organizer"
          className="inline-flex min-h-[44px] items-center rounded-md border border-[#17133A]/20 px-3 text-sm font-semibold text-[#17133A] hover:bg-[#17133A]/5"
        >
          Back to dashboard
        </Link>
      </div>

      {!isOnline && (
        <div
          role="alert"
          className="rounded-lg border-2 border-[#B42318] bg-[#B42318]/10 p-4 text-sm font-semibold text-[#B42318]"
        >
          Offline mode detected — Scans will show &ldquo;Not verified&rdquo; and
          will NOT admit tickets until internet returns.
        </div>
      )}

      {/* Result banner */}
      {outcome && (
        <section
          aria-live="assertive"
          role="status"
          className={`rounded-xl border-2 p-5 ${
            outcome.kind === "admitted"
              ? "border-[#137A4B] bg-[#137A4B]/10"
              : outcome.kind === "already_used"
                ? "border-[#FFB000] bg-[#FFB000]/20"
                : "border-[#B42318] bg-[#B42318]/10"
          }`}
        >
          {outcome.kind === "admitted" && (
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#137A4B]">
                Check-in Result
              </p>
              <h2 className="mt-1 text-2xl font-bold text-[#137A4B]">
                Admitted
              </h2>
              {outcome.attendeeEmail && (
                <p className="mt-1 text-sm font-medium text-[#17133A]">
                  Attendee: {outcome.attendeeEmail}
                </p>
              )}
              <p className="mt-1 text-xs text-[#17133A]/75">
                Checked in at {formatIst(outcome.checkedInAt)}
              </p>
            </div>
          )}

          {outcome.kind === "already_used" && (
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#17133A]">
                Check-in Result
              </p>
              <h2 className="mt-1 text-2xl font-bold text-[#17133A]">
                Already used
              </h2>
              {outcome.attendeeEmail && (
                <p className="mt-1 text-sm font-medium text-[#17133A]">
                  Attendee: {outcome.attendeeEmail}
                </p>
              )}
              <p className="mt-1 text-sm font-semibold text-[#B42318]">
                Previously checked in at {formatIst(outcome.checkedInAt)}
              </p>
            </div>
          )}

          {outcome.kind === "invalid" && (
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#B42318]">
                Check-in Result
              </p>
              <h2 className="mt-1 text-2xl font-bold text-[#B42318]">
                Invalid ticket
              </h2>
              <p className="mt-1 text-sm text-[#17133A]/80">
                No confirmed ticket matches this code.
              </p>
            </div>
          )}

          {outcome.kind === "not_verified" && (
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#B42318]">
                Verification Failed
              </p>
              <h2 className="mt-1 text-2xl font-bold text-[#B42318]">
                Not verified
              </h2>
              <p className="mt-1 text-sm text-[#17133A]/85">{outcome.reason}</p>
            </div>
          )}
        </section>
      )}

      {/* Camera QR Scanner */}
      <section
        aria-label="Camera QR scanner"
        className="rounded-lg border border-[#17133A]/15 bg-white p-5"
      >
        <h2 className="text-lg font-bold text-[#17133A]">Camera QR Scanner</h2>
        <p className="mt-1 text-sm text-[#17133A]/75">
          Point the camera at the attendee&apos;s FestPass QR code.
        </p>

        <div className="mt-4 overflow-hidden rounded-lg border border-[#17133A]/20 bg-[#17133A]">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`w-full max-h-72 object-cover ${
              cameraActive ? "block" : "hidden"
            }`}
          />
          {!cameraActive && (
            <div className="flex h-44 items-center justify-center px-4 text-center text-sm text-white/75">
              Camera preview is off.
            </div>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>

        {cameraError && (
          <p role="alert" className="mt-3 text-sm font-medium text-[#B42318]">
            {cameraError}
          </p>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          {!cameraActive ? (
            <button
              type="button"
              onClick={startCamera}
              className="inline-flex min-h-[44px] items-center rounded-md bg-[#3A2BD8] px-5 text-sm font-semibold text-white hover:bg-[#2F22B5]"
            >
              Start camera scanner
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex min-h-[44px] items-center rounded-md border border-[#17133A]/25 bg-white px-5 text-sm font-semibold text-[#17133A] hover:bg-[#17133A]/5"
            >
              Stop camera
            </button>
          )}
        </div>
      </section>

      {/* Manual Ticket Code Entry */}
      <section
        aria-label="Manual ticket code check-in"
        className="rounded-lg border border-[#17133A]/15 bg-white p-5"
      >
        <h2 className="text-lg font-bold text-[#17133A]">
          Manual Ticket Code Entry
        </h2>
        <form onSubmit={handleManualSubmit} className="mt-3 space-y-3">
          <div>
            <label
              htmlFor="manual-ticket-token"
              className="block text-sm font-semibold text-[#17133A]"
            >
              Ticket code
            </label>
            <input
              id="manual-ticket-token"
              type="text"
              value={manualToken}
              onChange={(e) => setManualToken(e.target.value)}
              placeholder="Paste 64-character ticket code..."
              className="mt-1 min-h-[44px] w-full rounded-md border border-[#17133A]/25 bg-white px-3 font-mono text-sm text-[#17133A] focus:border-[#3A2BD8] focus:outline-2 focus:outline-[#3A2BD8]"
            />
          </div>
          <button
            type="submit"
            disabled={verifying || !manualToken.trim()}
            className="inline-flex min-h-[44px] items-center rounded-md bg-[#3A2BD8] px-5 text-sm font-semibold text-white hover:bg-[#2F22B5] disabled:opacity-50"
          >
            {verifying ? "Verifying..." : "Verify & Admit"}
          </button>
        </form>
      </section>

      {/* Manual Attendee Lookup */}
      <section
        aria-label="Manual attendee lookup"
        className="rounded-lg border border-[#17133A]/15 bg-white p-5"
      >
        <h2 className="text-lg font-bold text-[#17133A]">
          Manual Attendee Lookup
        </h2>
        <p className="mt-1 text-sm text-[#17133A]/75">
          If the QR code cannot be scanned, search by student email or booking
          ID.
        </p>

        <form
          onSubmit={handleLookupSubmit}
          className="mt-3 flex flex-col gap-2 sm:flex-row"
        >
          <label htmlFor="lookup-query" className="sr-only">
            Student email or booking ID
          </label>
          <input
            id="lookup-query"
            type="search"
            value={lookupQuery}
            onChange={(e) => setLookupQuery(e.target.value)}
            placeholder="Student email or booking ID..."
            className="min-h-[44px] flex-1 rounded-md border border-[#17133A]/25 bg-white px-3 text-sm text-[#17133A] focus:border-[#3A2BD8] focus:outline-2 focus:outline-[#3A2BD8]"
          />
          <button
            type="submit"
            disabled={lookingUp}
            className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#17133A]/25 bg-white px-4 text-sm font-semibold text-[#17133A] hover:bg-[#17133A]/5 disabled:opacity-50"
          >
            {lookingUp ? "Searching..." : "Find attendee"}
          </button>
        </form>

        {lookupError && (
          <p role="alert" className="mt-3 text-sm font-medium text-[#B42318]">
            {lookupError}
          </p>
        )}

        {lookupResults && (
          <div className="mt-4 space-y-2">
            {lookupResults.length === 0 ? (
              <p className="text-sm text-[#17133A]/70">
                No matching bookings found.
              </p>
            ) : (
              lookupResults.map((match) => (
                <div
                  key={match.id}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-[#17133A]/15 p-3 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#17133A]">
                      {match.attendeeEmail}
                    </p>
                    <p className="font-mono text-xs text-[#17133A]/65">
                      {match.id} · {match.status}
                    </p>
                    {match.checkedInAt && (
                      <p className="text-xs font-medium text-[#137A4B]">
                        Checked in: {formatIst(match.checkedInAt)}
                      </p>
                    )}
                  </div>

                  {match.status === "confirmed" && match.ticketToken && (
                    <button
                      type="button"
                      disabled={verifying || Boolean(match.checkedInAt)}
                      onClick={() => verifyToken(match.ticketToken!)}
                      className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-md bg-[#3A2BD8] px-4 text-sm font-semibold text-white hover:bg-[#2F22B5] disabled:opacity-50"
                    >
                      {match.checkedInAt ? "Already checked in" : "Admit"}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </section>
    </div>
  );
}
