-- FestPass initial schema, RLS policies, atomic functions, and seed event
-- Requires pgcrypto (enabled by default in Supabase under extensions schema)

create extension if not exists pgcrypto with schema extensions;

-- 1. Profiles (always created as attendee on signup)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  role text not null default 'attendee' check (role in ('attendee', 'organizer')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Users can read own profile"
  on public.profiles for select
  to authenticated
  using ( (select auth.uid()) = id );

-- Auto-create attendee profile on auth.users insert
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, role)
  values (new.id, new.email, 'attendee')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. Events
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '',
  venue text not null,
  starts_at timestamptz not null,
  capacity integer not null default 100 check (capacity > 0),
  price_paise integer not null default 19900 check (price_paise > 0),
  created_at timestamptz not null default now()
);

alter table public.events enable row level security;

create policy "Events are publicly readable"
  on public.events for select
  to anon, authenticated
  using (true);

-- 3. Bookings
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null check (
    status in ('held', 'confirmed', 'expired', 'refund_pending', 'refunded', 'refund_failed')
  ),
  hold_expires_at timestamptz,
  razorpay_order_id text unique,
  ticket_token text unique,
  checked_in_at timestamptz,
  checked_in_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists bookings_one_active_per_user_idx
  on public.bookings (event_id, user_id)
  where status in ('held', 'confirmed');

create index if not exists bookings_event_status_idx
  on public.bookings (event_id, status);

create index if not exists bookings_user_created_idx
  on public.bookings (user_id, created_at desc);

alter table public.bookings enable row level security;

create policy "Users can read own bookings"
  on public.bookings for select
  to authenticated
  using ( (select auth.uid()) = user_id );

-- 4. Payments
create table if not exists public.payments (
  razorpay_payment_id text primary key,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  razorpay_order_id text,
  amount_paise integer not null check (amount_paise > 0),
  currency text not null default 'INR',
  status text not null check (
    status in ('captured', 'failed', 'refund_pending', 'refunded', 'refund_failed')
  ),
  refund_id text unique,
  refund_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists payments_booking_id_idx
  on public.payments (booking_id);

alter table public.payments enable row level security;

create policy "Users can read own payments"
  on public.payments for select
  to authenticated
  using (
    exists (
      select 1 from public.bookings b
      where b.id = booking_id
        and b.user_id = (select auth.uid())
    )
  );

-- 5. Webhook Events (service_role only)
create table if not exists public.webhook_events (
  event_id text primary key,
  type text not null,
  payload jsonb not null,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.webhook_events enable row level security;

-- 6. Check-in Logs (service_role only)
create table if not exists public.check_in_logs (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings(id) on delete set null,
  organizer_id uuid not null references public.profiles(id),
  token_attempted text,
  result text not null check (result in ('admitted', 'already_used', 'invalid')),
  created_at timestamptz not null default now()
);

create index if not exists check_in_logs_booking_idx
  on public.check_in_logs (booking_id, created_at desc);

alter table public.check_in_logs enable row level security;

-- 7. Rate Limits (shared Postgres store, service_role only)
create table if not exists public.rate_limits (
  key text primary key,
  count integer not null default 1,
  window_start timestamptz not null default now()
);

alter table public.rate_limits enable row level security;

-- 8. Atomic Seat Summary (safe aggregate counts for public display)
create or replace function public.get_event_seat_summary(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_capacity integer;
  v_confirmed integer;
  v_held integer;
begin
  select capacity into v_capacity
  from public.events
  where id = p_event_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'EVENT_NOT_FOUND');
  end if;

  select
    count(*) filter (where status = 'confirmed'),
    count(*) filter (where status = 'held' and hold_expires_at > now())
  into v_confirmed, v_held
  from public.bookings
  where event_id = p_event_id;

  return jsonb_build_object(
    'ok', true,
    'capacity', v_capacity,
    'confirmed_count', v_confirmed,
    'held_count', v_held,
    'free_count', greatest(0, v_capacity - v_confirmed - v_held),
    'server_now', now()
  );
end;
$$;

revoke all on function public.get_event_seat_summary(uuid) from public;
grant execute on function public.get_event_seat_summary(uuid) to anon, authenticated, service_role;

-- 9. Internal atomic reservation helper (used by both authenticated RPC and service_role RPC)
create or replace function public._reserve_seat_internal(p_event_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_capacity integer;
  v_existing public.bookings%rowtype;
  v_taken integer;
  v_booking public.bookings%rowtype;
begin
  if p_user_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'UNAUTHORIZED',
      'message', 'Please log in to book a ticket.'
    );
  end if;

  -- Lock event row to serialize seat counts across concurrent transactions
  select capacity into v_capacity
  from public.events
  where id = p_event_id
  for update;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'EVENT_NOT_FOUND',
      'message', 'Event not found.'
    );
  end if;

  -- Expire any holds whose 5-minute window has elapsed
  update public.bookings
  set status = 'expired',
      updated_at = now()
  where event_id = p_event_id
    and status = 'held'
    and hold_expires_at <= now();

  -- Return existing active booking (held or confirmed) if user already has one
  select * into v_existing
  from public.bookings
  where event_id = p_event_id
    and user_id = p_user_id
    and status in ('held', 'confirmed')
  limit 1;

  if found then
    return jsonb_build_object(
      'ok', true,
      'already_exists', true,
      'booking', to_jsonb(v_existing),
      'server_now', now()
    );
  end if;

  -- Count held + confirmed seats
  select count(*) into v_taken
  from public.bookings
  where event_id = p_event_id
    and status in ('held', 'confirmed');

  if v_taken >= v_capacity then
    return jsonb_build_object(
      'ok', false,
      'code', 'SOLD_OUT',
      'message', 'All seats are taken. Held seats may free up in a few minutes.'
    );
  end if;

  -- Insert a 5-minute hold using database server time
  insert into public.bookings (event_id, user_id, status, hold_expires_at)
  values (p_event_id, p_user_id, 'held', now() + interval '5 minutes')
  returning * into v_booking;

  return jsonb_build_object(
    'ok', true,
    'already_exists', false,
    'booking', to_jsonb(v_booking),
    'server_now', now()
  );
end;
$$;

revoke all on function public._reserve_seat_internal(uuid, uuid) from public;

-- Authenticated user RPC: always uses auth.uid(), never accepts user_id from caller
create or replace function public.reserve_seat(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public._reserve_seat_internal(p_event_id, auth.uid());
end;
$$;

revoke all on function public.reserve_seat(uuid) from public;
grant execute on function public.reserve_seat(uuid) to authenticated;

-- Service-role RPC (for server routes & concurrency testing)
create or replace function public.reserve_seat_for_user(p_event_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public._reserve_seat_internal(p_event_id, p_user_id);
end;
$$;

revoke all on function public.reserve_seat_for_user(uuid, uuid) from public;
grant execute on function public.reserve_seat_for_user(uuid, uuid) to service_role;

-- 10. Atomic payment confirmation (service_role only)
create or replace function public.confirm_payment(
  p_booking_id uuid,
  p_razorpay_payment_id text,
  p_razorpay_order_id text,
  p_amount_paise integer,
  p_currency text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_event_id uuid;
  v_event public.events%rowtype;
  v_booking public.bookings%rowtype;
  v_existing_payment public.payments%rowtype;
  v_taken integer;
  v_other_active boolean;
  v_token text;
begin
  -- Find event_id so we lock event first, then booking (prevents deadlocks)
  select event_id into v_event_id
  from public.bookings
  where id = p_booking_id;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'BOOKING_NOT_FOUND',
      'message', 'Booking not found.'
    );
  end if;

  select * into v_event
  from public.events
  where id = v_event_id
  for update;

  select * into v_booking
  from public.bookings
  where id = p_booking_id
  for update;

  -- Idempotency: if this payment was already processed, return same result
  select * into v_existing_payment
  from public.payments
  where razorpay_payment_id = p_razorpay_payment_id;

  if found then
    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'action', case
        when v_existing_payment.status = 'captured' then 'confirmed'
        else v_existing_payment.status
      end,
      'booking', to_jsonb(v_booking),
      'payment', to_jsonb(v_existing_payment)
    );
  end if;

  -- Verify order ID, amount, and currency
  if v_booking.razorpay_order_id is distinct from p_razorpay_order_id then
    return jsonb_build_object(
      'ok', false,
      'code', 'ORDER_MISMATCH',
      'message', 'Payment order ID does not match booking.'
    );
  end if;

  if p_amount_paise <> v_event.price_paise or upper(coalesce(p_currency, '')) <> 'INR' then
    return jsonb_build_object(
      'ok', false,
      'code', 'AMOUNT_MISMATCH',
      'message', 'Payment amount or currency does not match event price.'
    );
  end if;

  -- Expire any stale holds on this event
  update public.bookings
  set status = 'expired',
      updated_at = now()
  where event_id = v_event_id
    and status = 'held'
    and hold_expires_at <= now();

  -- Re-read booking after expiry sweep
  select * into v_booking
  from public.bookings
  where id = p_booking_id;

  -- Case 1: Booking already confirmed -> duplicate payment, refund without cancelling ticket
  if v_booking.status = 'confirmed' then
    insert into public.payments (
      razorpay_payment_id, booking_id, razorpay_order_id, amount_paise, currency, status
    ) values (
      p_razorpay_payment_id, v_booking.id, p_razorpay_order_id, p_amount_paise, upper(p_currency), 'refund_pending'
    )
    returning * into v_existing_payment;

    return jsonb_build_object(
      'ok', true,
      'idempotent', false,
      'action', 'refund_duplicate',
      'booking', to_jsonb(v_booking),
      'payment', to_jsonb(v_existing_payment)
    );
  end if;

  -- Case 2: Active hold -> confirm booking & generate 32-byte random ticket token
  if v_booking.status = 'held' then
    v_token := encode(extensions.gen_random_bytes(32), 'hex');

    update public.bookings
    set status = 'confirmed',
        ticket_token = v_token,
        updated_at = now()
    where id = v_booking.id
    returning * into v_booking;

    insert into public.payments (
      razorpay_payment_id, booking_id, razorpay_order_id, amount_paise, currency, status
    ) values (
      p_razorpay_payment_id, v_booking.id, p_razorpay_order_id, p_amount_paise, upper(p_currency), 'captured'
    )
    returning * into v_existing_payment;

    return jsonb_build_object(
      'ok', true,
      'idempotent', false,
      'action', 'confirmed',
      'booking', to_jsonb(v_booking),
      'payment', to_jsonb(v_existing_payment)
    );
  end if;

  -- Case 3: Expired hold -> confirm only if seat is free and user has no other active booking
  if v_booking.status = 'expired' then
    select count(*) into v_taken
    from public.bookings
    where event_id = v_event_id
      and status in ('held', 'confirmed');

    select exists (
      select 1 from public.bookings
      where event_id = v_event_id
        and user_id = v_booking.user_id
        and status in ('held', 'confirmed')
        and id <> v_booking.id
    ) into v_other_active;

    if v_taken < v_event.capacity and not v_other_active then
      v_token := encode(extensions.gen_random_bytes(32), 'hex');

      update public.bookings
      set status = 'confirmed',
          ticket_token = v_token,
          updated_at = now()
      where id = v_booking.id
      returning * into v_booking;

      insert into public.payments (
        razorpay_payment_id, booking_id, razorpay_order_id, amount_paise, currency, status
      ) values (
        p_razorpay_payment_id, v_booking.id, p_razorpay_order_id, p_amount_paise, upper(p_currency), 'captured'
      )
      returning * into v_existing_payment;

      return jsonb_build_object(
        'ok', true,
        'idempotent', false,
        'action', 'confirmed_late',
        'booking', to_jsonb(v_booking),
        'payment', to_jsonb(v_existing_payment)
      );
    else
      update public.bookings
      set status = 'refund_pending',
          updated_at = now()
      where id = v_booking.id
      returning * into v_booking;

      insert into public.payments (
        razorpay_payment_id, booking_id, razorpay_order_id, amount_paise, currency, status
      ) values (
        p_razorpay_payment_id, v_booking.id, p_razorpay_order_id, p_amount_paise, upper(p_currency), 'refund_pending'
      )
      returning * into v_existing_payment;

      return jsonb_build_object(
        'ok', true,
        'idempotent', false,
        'action', 'refund_late',
        'booking', to_jsonb(v_booking),
        'payment', to_jsonb(v_existing_payment)
      );
    end if;
  end if;

  -- Case 4: Booking already marked for refund
  insert into public.payments (
    razorpay_payment_id, booking_id, razorpay_order_id, amount_paise, currency, status
  ) values (
    p_razorpay_payment_id, v_booking.id, p_razorpay_order_id, p_amount_paise, upper(p_currency), 'refund_pending'
  )
  returning * into v_existing_payment;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'action', 'refund_late',
    'booking', to_jsonb(v_booking),
    'payment', to_jsonb(v_existing_payment)
  );
end;
$$;

revoke all on function public.confirm_payment(uuid, text, text, integer, text) from public;
grant execute on function public.confirm_payment(uuid, text, text, integer, text) to service_role;

-- 11. Atomic Check-In (service_role only)
create or replace function public.check_in(p_ticket_token text, p_organizer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking_id uuid;
  v_checked_in_at timestamptz;
begin
  -- Atomic one-time check-in update
  update public.bookings
  set checked_in_at = now(),
      checked_in_by = p_organizer_id,
      updated_at = now()
  where ticket_token = p_ticket_token
    and status = 'confirmed'
    and checked_in_at is null
  returning id, checked_in_at into v_booking_id, v_checked_in_at;

  if found then
    insert into public.check_in_logs (booking_id, organizer_id, token_attempted, result)
    values (v_booking_id, p_organizer_id, p_ticket_token, 'admitted');

    return jsonb_build_object(
      'ok', true,
      'result', 'admitted',
      'booking_id', v_booking_id,
      'checked_in_at', v_checked_in_at
    );
  end if;

  -- Check if ticket exists and was already used
  select id, checked_in_at into v_booking_id, v_checked_in_at
  from public.bookings
  where ticket_token = p_ticket_token
    and status = 'confirmed';

  if found then
    insert into public.check_in_logs (booking_id, organizer_id, token_attempted, result)
    values (v_booking_id, p_organizer_id, p_ticket_token, 'already_used');

    return jsonb_build_object(
      'ok', true,
      'result', 'already_used',
      'booking_id', v_booking_id,
      'checked_in_at', v_checked_in_at
    );
  end if;

  -- Invalid or unconfirmed ticket
  insert into public.check_in_logs (booking_id, organizer_id, token_attempted, result)
  values (null, p_organizer_id, p_ticket_token, 'invalid');

  return jsonb_build_object(
    'ok', true,
    'result', 'invalid',
    'booking_id', null,
    'checked_in_at', null
  );
end;
$$;

revoke all on function public.check_in(text, uuid) from public;
grant execute on function public.check_in(text, uuid) to service_role;

-- 12. Shared Rate Limiter (service_role only)
create or replace function public.check_rate_limit(
  p_key text,
  p_max_requests integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_window_start timestamptz;
begin
  insert into public.rate_limits (key, count, window_start)
  values (p_key, 1, now())
  on conflict (key) do update
    set count = case
          when public.rate_limits.window_start + make_interval(secs => p_window_seconds) <= now()
            then 1
          else public.rate_limits.count + 1
        end,
        window_start = case
          when public.rate_limits.window_start + make_interval(secs => p_window_seconds) <= now()
            then now()
          else public.rate_limits.window_start
        end
  returning count, window_start into v_count, v_window_start;

  return v_count <= p_max_requests;
end;
$$;

revoke all on function public.check_rate_limit(text, integer, integer) from public;
grant execute on function public.check_rate_limit(text, integer, integer) to service_role;

-- 13. Seed the single college fest event (100 seats, ₹199 = 19900 paise)
insert into public.events (slug, name, description, venue, starts_at, capacity, price_paise)
values (
  'festpass-2026',
  'FestPass 2026 — Annual College Fest',
  'One night of live music, flagship tech & cultural showcases, and campus food stalls. One pass per student.',
  'Main Auditorium & Open Air Theatre',
  '2026-12-31T18:00:00+05:30',
  100,
  19900
)
on conflict (slug) do nothing;
