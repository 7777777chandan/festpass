-- Revoke explicit anon/authenticated EXECUTE grants on internal/service-only SECURITY DEFINER functions
-- and add covering indexes on foreign keys.

revoke all on function public.handle_new_user() from public, anon, authenticated;

revoke all on function public._reserve_seat_internal(uuid, uuid) from public, anon, authenticated;

revoke all on function public.reserve_seat(uuid) from public, anon;
grant execute on function public.reserve_seat(uuid) to authenticated, service_role;

revoke all on function public.reserve_seat_for_user(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reserve_seat_for_user(uuid, uuid) to service_role;

revoke all on function public.confirm_payment(uuid, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.confirm_payment(uuid, text, text, integer, text) to service_role;

revoke all on function public.check_in(text, uuid) from public, anon, authenticated;
grant execute on function public.check_in(text, uuid) to service_role;

revoke all on function public.check_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.check_rate_limit(text, integer, integer) to service_role;

create index if not exists bookings_checked_in_by_idx
  on public.bookings (checked_in_by)
  where checked_in_by is not null;

create index if not exists check_in_logs_organizer_idx
  on public.check_in_logs (organizer_id);
