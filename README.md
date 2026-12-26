# FestPass / TurnstileFest

A mobile-first college fest ticket booking and gate check-in web application.

- **Live URL:** https://turnstilefest.vercel.app
- **Repository:** https://github.com/7777777chandan/festpass

## Stack

- **Framework:** Next.js 16 (App Router, TypeScript strict)
- **Styling:** Tailwind CSS v4 (`Bricolage Grotesque` headings, `Instrument Sans` body)
- **Database & Auth:** Supabase (Postgres, Auth, Row Level Security)
- **Payments (Mock Mode):** Beeceptor Razorpay Mock (`RAZORPAY_API_BASE=https://razorpay-mock-api.proxy.beeceptor.com`) with server-generated HMAC-SHA256 signed webhooks
- **Validation & Testing:** Zod, Vitest, Docker Postgres 16
- **Hosting:** Vercel (Hobby plan)

## Features

- **Public Event Page (`/`):** Event details, ₹199 pass price, 10×10 live seat availability grid (free, held, booked), and one-click reservation.
- **Role-Based Auth (`/login`, `/signup`):** Signup always creates an `attendee` profile via database trigger. Roles are checked on the server for every protected page and API route.
- **5-Minute Atomic Hold (`/checkout/[id]`):** Server-time 5-minute reservation countdown (`timestamptz`), order creation via `RAZORPAY_API_BASE`, and a clearly labelled **Mock Payment Page** with **Success**, **Failure**, and **Late Payment** simulation buttons.
- **Booking Status (`/booking/[id]`):** Handles confirming, confirmed, failed, expired, refunding, and manual payment reconciliation.
- **Owner-Only QR Tickets (`/tickets`):** Torn-stub ticket layout with a 32-byte random `ticket_token` rendered as a black-on-white QR code, plus booking history.
- **Organizer Dashboard (`/organizer`):** Live seat counts, checked-in count, captured revenue, refund counts, search, **Recheck payment**, and **Retry refund**.
- **Gate Check-in (`/organizer/check-in`):** Camera QR scanner (`jsQR`), manual ticket code entry, manual attendee lookup by email/booking ID, atomic one-time admission, and an offline `"Not verified"` guard.

## Local Setup

1. **Clone and install:**
   ```bash
   git clone https://github.com/7777777chandan/festpass.git
   cd festpass
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env.local` and fill in your Supabase keys:
   ```bash
   cp .env.example .env.local
   ```
   Required variables:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-only)
   - `RAZORPAY_API_BASE=https://razorpay-mock-api.proxy.beeceptor.com`
   - `NEXT_PUBLIC_RAZORPAY_KEY_ID=rzp_test_mock`
   - `RAZORPAY_KEY_SECRET`
   - `RAZORPAY_WEBHOOK_SECRET`
   - `NEXT_PUBLIC_APP_URL=http://localhost:3000`

3. **Apply database migrations:**
   Run the SQL files in `supabase/migrations/` against your Supabase project in order:
   - `supabase/migrations/20261226000001_init_festpass.sql`
   - `supabase/migrations/20261226000002_fix_function_grants_and_indexes.sql`

4. **Run locally:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

5. **Run checks & tests:**
   ```bash
   npx next typegen && npx tsc --noEmit
   npm run lint
   npm run build
   ```
   To run the full Vitest suite (including 200-concurrent-reservation and double-scan tests against Postgres 16):
   ```bash
   docker run --rm -d --name festpass-test-pg -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=festpass -p 127.0.0.1:54332:5432 postgres:16-alpine -c max_connections=300
   npm test
   docker stop festpass-test-pg
   ```

## How to Create an Organizer Account

Signups always create an `attendee` account (`profiles.role = 'attendee'`), and RLS prevents users from changing their own role. To promote a user to `organizer`:

1. Sign up with that email on `/signup`.
2. Open your Supabase Dashboard → **Table Editor** → **`profiles`** (or **SQL Editor**).
3. Update that user's `role` column from `attendee` to `organizer`:
   ```sql
   update public.profiles
   set role = 'organizer'
   where email = 'your-organizer@college.edu';
   ```

## Technical Decisions

- **Atomic Seat Reservation (`reserve_seat`):** Locks the `events` row with `SELECT ... FOR UPDATE`, expires any stale holds (`hold_expires_at <= now()`), returns any existing active booking for the user, and only inserts a new 5-minute hold if `held + confirmed < 100`. A partial unique index on `(event_id, user_id) where status in ('held', 'confirmed')` guarantees at most one active booking per user.
- **Mock Payment Gateway (`RAZORPAY_API_BASE`):** Because Razorpay Test Mode requires PAN verification, `src/lib/razorpay.ts` targets `RAZORPAY_API_BASE` (`https://razorpay-mock-api.proxy.beeceptor.com`). Since Beeceptor's mock endpoints return `200 OK` with empty bodies (or may return fixed/repeated IDs), order creation generates unique `order_mock_*` fallback IDs when needed so `bookings.razorpay_order_id` remains unique, and surfaces clear errors on HTTP `429` or `5xx`.
- **Server-Signed Mock Webhooks (`/api/payments/mock-complete`):** Instead of trusting client-side payment success, the mock checkout calls `/api/payments/mock-complete`, which creates/reuses the order on the server, builds a Razorpay-format webhook event (`payment.captured` or `payment.failed`), signs the raw JSON body with **HMAC-SHA256** (`RAZORPAY_WEBHOOK_SECRET`), and passes it through `processSignedWebhook` (`src/lib/webhook-service.ts`) — exercising signature verification, `webhook_events` deduplication, and `confirm_payment` RPC.
- **Atomic One-Time Check-In (`check_in`):** Updates `bookings.checked_in_at = now()` only where `ticket_token = p_ticket_token AND status = 'confirmed' AND checked_in_at IS NULL`, and logs every attempt (`admitted`, `already_used`, `invalid`) in `check_in_logs`.
- **Shared Rate Limiting:** `rate_limits` Postgres table + `check_rate_limit` RPC limits login, signup, reservations, order creation, and check-in across serverless instances.

## Edge Cases Handled

- **200 concurrent users:** Serialized via row lock on `events`; at most 100 reservations succeed.
- **Double-click booking:** Returns the user's existing active hold without consuming a second seat.
- **Repeated / out-of-order webhooks:** Deduplicated by `x-razorpay-event-id` in `webhook_events` (`processed_at` set only after DB work succeeds) and idempotent `confirm_payment`; `payment.failed` never overwrites a `captured` payment.
- **Late payment after hold expiry:** `confirm_payment` confirms (`confirmed_late`) if a seat is still free and the user has no other active booking; otherwise marks `refund_pending` (`refund_late`) and triggers a refund.
- **Duplicate payment on confirmed booking:** Marks the extra payment for refund (`refund_duplicate`) without cancelling the confirmed ticket.
- **Failed refunds:** Recorded as `refund_failed`; organizers can click **Retry refund**, which checks existing refunds on the gateway first so a payment is never refunded twice.
- **Concurrent check-in scans:** Only one scanner receives `admitted`; the second receives `already_used` with the original check-in timestamp.
- **Offline scanning:** Displays `"Not verified"` and never admits a ticket without a live server response.

## Known Limitations

- **Mock Payments:** Currently configured for Beeceptor mock mode (`RAZORPAY_API_BASE`). Switching to live Razorpay Test Mode requires setting `RAZORPAY_API_BASE=https://api.razorpay.com`, adding real `rzp_test_*` keys, and loading Razorpay Checkout.js in `CheckoutClient`.
- **Camera Permissions:** Browser camera QR scanning requires HTTPS (`https://turnstilefest.vercel.app` or `localhost`) and camera permission; manual code entry and email/booking lookup are always available as fallbacks.
- **Untested in Live E2E Automation:** All 15 Vitest unit/DB/webhook tests passed and public pages (`/`, `/login`, `/organizer` redirect, 360px layout) were verified in-browser on `https://turnstilefest.vercel.app`, while authenticated phone checkout and physical camera QR scanning are ready for manual verification via the checklist below.

## Live Test Checklist

1. Open **https://turnstilefest.vercel.app** on a phone (`360px` width) and verify the event details and 10×10 seat grid load cleanly.
2. Sign up as a student (`/signup`), log in, and click **Book ticket — ₹199** to start a 5-minute hold.
3. On the Mock Payment Page, click **Pay ₹199 (Simulate Success)** and verify `/booking/[id]` shows **Confirmed**.
4. Open **My Tickets** (`/tickets`) and verify your torn-stub QR ticket is visible.
5. Promote an organizer account in Supabase `profiles`, log in as that organizer, and open `/organizer` → **Open Check-in Scanner**.
6. Scan or paste the ticket code: first scan shows **Admitted**; second scan shows **Already used** with the timestamp.
