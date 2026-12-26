import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const DB_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://postgres:postgres@127.0.0.1:54332/festpass";

const pool = new Pool({
  connectionString: DB_URL,
  max: 220,
});

let eventId: string;

async function createTestUser(email: string): Promise<string> {
  const id = crypto.randomUUID();
  await pool.query(
    `insert into auth.users (id, email) values ($1, $2)`,
    [id, email]
  );
  return id;
}

describe("FestPass database schema, RLS, and atomic functions", () => {
  beforeAll(async () => {
    // Wait for Postgres to accept connections
    for (let i = 0; i < 30; i++) {
      try {
        await pool.query("select 1");
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 300));
      }
    }

    // Create minimal Supabase auth/role stubs so migrations run identically
    await pool.query(`
      drop schema if exists public cascade;
      create schema public;
      do $$ begin
        if not exists (select 1 from pg_roles where rolname = 'anon') then
          create role anon nologin;
        end if;
        if not exists (select 1 from pg_roles where rolname = 'authenticated') then
          create role authenticated nologin;
        end if;
        if not exists (select 1 from pg_roles where rolname = 'service_role') then
          create role service_role nologin bypassrls;
        end if;
      end $$;

      create schema if not exists auth;
      create schema if not exists extensions;

      create table if not exists auth.users (
        id uuid primary key,
        email text unique,
        created_at timestamptz not null default now()
      );

      create or replace function auth.uid()
      returns uuid
      language sql
      stable
      as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;

      grant usage on schema public to anon, authenticated, service_role;
      grant select on all tables in schema public to anon, authenticated;
      grant all on all tables in schema public to service_role;
    `);

    const m1 = fs.readFileSync(
      path.join(
        process.cwd(),
        "supabase/migrations/20261226000001_init_festpass.sql"
      ),
      "utf8"
    );
    const m2 = fs.readFileSync(
      path.join(
        process.cwd(),
        "supabase/migrations/20261226000002_fix_function_grants_and_indexes.sql"
      ),
      "utf8"
    );

    await pool.query(m1);
    await pool.query(m2);

    // Ensure anon/authenticated have table privileges (RLS still enforces row access)
    await pool.query(`
      grant select on public.events to anon, authenticated;
      grant select on public.profiles, public.bookings, public.payments to authenticated;
    `);

    const res = await pool.query(
      `select id from public.events where slug = 'festpass-2026'`
    );
    eventId = res.rows[0].id;
  }, 60000);

  beforeEach(async () => {
    await pool.query(`
      truncate public.check_in_logs, public.payments, public.bookings, public.webhook_events, public.rate_limits cascade;
      delete from auth.users;
    `);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("handles 200 simultaneous reserve_seat calls and never exceeds 100 seats", async () => {
    const userIds = await Promise.all(
      Array.from({ length: 200 }, (_, i) =>
        createTestUser(`student${i}@college.edu`)
      )
    );

    const results = await Promise.all(
      userIds.map((uid) =>
        pool
          .query(`select public.reserve_seat_for_user($1, $2) as res`, [
            eventId,
            uid,
          ])
          .then((r) => r.rows[0].res)
      )
    );

    const succeeded = results.filter((r) => r.ok === true);
    const soldOut = results.filter(
      (r) => r.ok === false && r.code === "SOLD_OUT"
    );

    expect(succeeded).toHaveLength(100);
    expect(soldOut).toHaveLength(100);

    const countRes = await pool.query(
      `select count(*)::int as cnt from public.bookings where event_id = $1 and status in ('held', 'confirmed')`,
      [eventId]
    );
    expect(countRes.rows[0].cnt).toBe(100);
  }, 30000);

  it("prevents duplicate bookings when one user double-clicks", async () => {
    const uid = await createTestUser("double@college.edu");

    const [r1, r2] = await Promise.all([
      pool
        .query(`select public.reserve_seat_for_user($1, $2) as res`, [
          eventId,
          uid,
        ])
        .then((r) => r.rows[0].res),
      pool
        .query(`select public.reserve_seat_for_user($1, $2) as res`, [
          eventId,
          uid,
        ])
        .then((r) => r.rows[0].res),
    ]);

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r1.booking.id).toBe(r2.booking.id);

    const countRes = await pool.query(
      `select count(*)::int as cnt from public.bookings where user_id = $1`,
      [uid]
    );
    expect(countRes.rows[0].cnt).toBe(1);
  });

  it("frees expired holds automatically on the next reservation", async () => {
    const users = await Promise.all(
      Array.from({ length: 101 }, (_, i) =>
        createTestUser(`exp${i}@college.edu`)
      )
    );

    // Fill 100 seats
    for (let i = 0; i < 100; i++) {
      const res = await pool.query(
        `select public.reserve_seat_for_user($1, $2) as res`,
        [eventId, users[i]]
      );
      expect(res.rows[0].res.ok).toBe(true);
    }

    // 101st user is rejected
    const fullRes = await pool.query(
      `select public.reserve_seat_for_user($1, $2) as res`,
      [eventId, users[100]]
    );
    expect(fullRes.rows[0].res.ok).toBe(false);
    expect(fullRes.rows[0].res.code).toBe("SOLD_OUT");

    // Expire user 0's hold
    await pool.query(
      `update public.bookings set hold_expires_at = now() - interval '1 second' where user_id = $1`,
      [users[0]]
    );

    // Now 101st user succeeds
    const retryRes = await pool.query(
      `select public.reserve_seat_for_user($1, $2) as res`,
      [eventId, users[100]]
    );
    expect(retryRes.rows[0].res.ok).toBe(true);
  });

  it("confirms valid payment, handles late payment (with/without free seat), and refunds duplicates", async () => {
    const u1 = await createTestUser("pay1@college.edu");
    const r1 = await pool.query(
      `select public.reserve_seat_for_user($1, $2) as res`,
      [eventId, u1]
    );
    const b1 = r1.rows[0].res.booking;

    await pool.query(
      `update public.bookings set razorpay_order_id = 'order_1' where id = $1`,
      [b1.id]
    );

    // Wrong amount rejected
    const badAmount = await pool.query(
      `select public.confirm_payment($1, 'pay_bad', 'order_1', 100, 'INR') as res`,
      [b1.id]
    );
    expect(badAmount.rows[0].res.ok).toBe(false);
    expect(badAmount.rows[0].res.code).toBe("AMOUNT_MISMATCH");

    // Valid payment confirms and issues ticket token
    const okPay = await pool.query(
      `select public.confirm_payment($1, 'pay_1', 'order_1', 19900, 'INR') as res`,
      [b1.id]
    );
    expect(okPay.rows[0].res.ok).toBe(true);
    expect(okPay.rows[0].res.action).toBe("confirmed");
    expect(okPay.rows[0].res.booking.ticket_token).toHaveLength(64);

    // Duplicate payment on same confirmed booking marks refund_pending without cancelling ticket
    const dupPay = await pool.query(
      `select public.confirm_payment($1, 'pay_2', 'order_1', 19900, 'INR') as res`,
      [b1.id]
    );
    expect(dupPay.rows[0].res.ok).toBe(true);
    expect(dupPay.rows[0].res.action).toBe("refund_duplicate");
    expect(dupPay.rows[0].res.booking.status).toBe("confirmed");

    // Idempotent replay of pay_1
    const replay = await pool.query(
      `select public.confirm_payment($1, 'pay_1', 'order_1', 19900, 'INR') as res`,
      [b1.id]
    );
    expect(replay.rows[0].res.idempotent).toBe(true);
  });

  it("admits a ticket only once even under concurrent check-in scans", async () => {
    const attendee = await createTestUser("scan@college.edu");
    const organizer = await createTestUser("org@college.edu");
    await pool.query(
      `update public.profiles set role = 'organizer' where id = $1`,
      [organizer]
    );

    const r = await pool.query(
      `select public.reserve_seat_for_user($1, $2) as res`,
      [eventId, attendee]
    );
    const bId = r.rows[0].res.booking.id;
    await pool.query(
      `update public.bookings set razorpay_order_id = 'order_scan' where id = $1`,
      [bId]
    );
    const conf = await pool.query(
      `select public.confirm_payment($1, 'pay_scan', 'order_scan', 19900, 'INR') as res`,
      [bId]
    );
    const token = conf.rows[0].res.booking.ticket_token;

    const [s1, s2] = await Promise.all([
      pool
        .query(`select public.check_in($1, $2) as res`, [token, organizer])
        .then((x) => x.rows[0].res),
      pool
        .query(`select public.check_in($1, $2) as res`, [token, organizer])
        .then((x) => x.rows[0].res),
    ]);

    const results = [s1.result, s2.result].sort();
    expect(results).toEqual(["admitted", "already_used"]);

    const inv = await pool.query(`select public.check_in('bad-token', $1) as res`, [
      organizer,
    ]);
    expect(inv.rows[0].res.result).toBe("invalid");
  });

  it("prevents authenticated users from changing their own role or writing bookings directly", async () => {
    const uid = await createTestUser("rls@college.edu");
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("set local role authenticated");
      await client.query(
        `select set_config('request.jwt.claim.sub', $1, true)`,
        [uid]
      );

      await expect(
        client.query(
          `update public.profiles set role = 'organizer' where id = $1`,
          [uid]
        )
      ).rejects.toThrow();

      await expect(
        client.query(
          `insert into public.bookings (event_id, user_id, status) values ($1, $2, 'confirmed')`,
          [eventId, uid]
        )
      ).rejects.toThrow();

      await client.query("rollback");
    } finally {
      client.release();
    }
  });

  it("handles late payment after expiry: confirms if a seat is free, marks refund_pending if full", async () => {
    // 1. Late payment WITH a free seat -> confirmed_late
    const uLateOk = await createTestUser("late_ok@college.edu");
    const rOk = await pool.query(
      `select public.reserve_seat_for_user($1, $2) as res`,
      [eventId, uLateOk]
    );
    const bOkId = rOk.rows[0].res.booking.id;
    await pool.query(
      `update public.bookings set razorpay_order_id = 'order_late_ok', hold_expires_at = now() - interval '1 minute' where id = $1`,
      [bOkId]
    );

    const lateOkRes = await pool.query(
      `select public.confirm_payment($1, 'pay_late_ok', 'order_late_ok', 19900, 'INR') as res`,
      [bOkId]
    );
    expect(lateOkRes.rows[0].res.ok).toBe(true);
    expect(lateOkRes.rows[0].res.action).toBe("confirmed_late");
    expect(lateOkRes.rows[0].res.booking.status).toBe("confirmed");
    expect(lateOkRes.rows[0].res.booking.ticket_token).toHaveLength(64);

    // 2. Late payment WITHOUT a free seat -> refund_late
    const uLateFull = await createTestUser("late_full@college.edu");
    const rFull = await pool.query(
      `select public.reserve_seat_for_user($1, $2) as res`,
      [eventId, uLateFull]
    );
    const bFullId = rFull.rows[0].res.booking.id;
    await pool.query(
      `update public.bookings set razorpay_order_id = 'order_late_full', hold_expires_at = now() - interval '1 minute' where id = $1`,
      [bFullId]
    );

    // Fill remaining 99 seats (uLateOk already holds 1 confirmed seat)
    const fillers = await Promise.all(
      Array.from({ length: 99 }, (_, i) =>
        createTestUser(`filler${i}@college.edu`)
      )
    );
    for (const fId of fillers) {
      const fRes = await pool.query(
        `select public.reserve_seat_for_user($1, $2) as res`,
        [eventId, fId]
      );
      expect(fRes.rows[0].res.ok).toBe(true);
    }

    const lateFullRes = await pool.query(
      `select public.confirm_payment($1, 'pay_late_full', 'order_late_full', 19900, 'INR') as res`,
      [bFullId]
    );
    expect(lateFullRes.rows[0].res.ok).toBe(true);
    expect(lateFullRes.rows[0].res.action).toBe("refund_late");
    expect(lateFullRes.rows[0].res.booking.status).toBe("refund_pending");
  }, 30000);

  it("prevents an attendee from reading another user's booking or ticket token via RLS", async () => {
    const owner = await createTestUser("owner@college.edu");
    const snooper = await createTestUser("snooper@college.edu");

    const r = await pool.query(
      `select public.reserve_seat_for_user($1, $2) as res`,
      [eventId, owner]
    );
    const bId = r.rows[0].res.booking.id;
    await pool.query(
      `update public.bookings set razorpay_order_id = 'order_priv' where id = $1`,
      [bId]
    );
    await pool.query(
      `select public.confirm_payment($1, 'pay_priv', 'order_priv', 19900, 'INR')`,
      [bId]
    );

    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("set local role authenticated");
      await client.query(
        `select set_config('request.jwt.claim.sub', $1, true)`,
        [snooper]
      );

      const snoopBookings = await client.query(
        `select id, ticket_token from public.bookings where id = $1`,
        [bId]
      );
      expect(snoopBookings.rows).toHaveLength(0);

      await client.query("rollback");
    } finally {
      client.release();
    }
  });
});
