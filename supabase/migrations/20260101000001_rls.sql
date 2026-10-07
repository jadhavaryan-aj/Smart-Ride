-- =============================================================================
-- SmartRide — Row Level Security, grants and public views
--
-- Principles
--   1. Deny by default: RLS is enabled on every table and no table is publicly writable.
--   2. Table privileges are narrowed with column-level GRANTs, so even a row a user *may* update
--      cannot have sensitive columns (role, verification, ratings, seat counts, status) changed.
--   3. Multi-table state changes are SECURITY DEFINER functions (next migration) that re-check
--      permissions on the server. The browser is never the authority.
--   4. Policies that need to look at other tables go through SECURITY DEFINER helpers, which avoids
--      the "infinite recursion detected in policy" trap.
-- =============================================================================

-- ------------------------------------------------------------------- helpers
-- These run with the owner's rights on purpose (they read profiles/rides regardless of RLS) but only
-- ever answer questions about auth.uid().

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and account_status = 'active');
$$;

create or replace function public.is_active_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and account_status = 'active');
$$;

create or replace function public.is_verified() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and account_status = 'active' and verification_status = 'verified');
$$;

create or replace function public.is_ride_driver(p_ride uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.rides where id = p_ride and driver_id = auth.uid());
$$;

create or replace function public.is_ride_participant(p_ride uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.rides where id = p_ride and driver_id = auth.uid())
      or exists (select 1 from public.ride_passengers where ride_id = p_ride and passenger_id = auth.uid() and status in ('confirmed', 'boarded', 'dropped_off'));
$$;

create or replace function public.has_ride_request(p_ride uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.ride_requests where ride_id = p_ride and passenger_id = auth.uid());
$$;

-- ------------------------------------------------------------- default lock-down

alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant usage on schema public to anon, authenticated;

grant execute on function public.is_admin(), public.is_active_member(), public.is_verified(),
  public.is_ride_driver(uuid), public.is_ride_participant(uuid), public.has_ride_request(uuid) to authenticated;

-- ---------------------------------------------------------------------- enable

alter table public.app_settings enable row level security;
alter table public.allowed_email_domains enable row level security;
alter table public.profiles enable row level security;
alter table public.campus_verifications enable row level security;
alter table public.user_preferences enable row level security;
alter table public.emergency_contacts enable row level security;
alter table public.saved_places enable row level security;
alter table public.rides enable row level security;
alter table public.ride_stops enable row level security;
alter table public.ride_requests enable row level security;
alter table public.ride_passengers enable row level security;
alter table public.ride_live_locations enable row level security;
alter table public.ride_messages enable row level security;
alter table public.notifications enable row level security;
alter table public.ratings enable row level security;
alter table public.reports enable row level security;
alter table public.audit_log enable row level security;

-- ------------------------------------------------------------ app configuration

grant select on public.allowed_email_domains to anon, authenticated;
create policy allowed_domains_read on public.allowed_email_domains for select to anon, authenticated using (true);

-- Readable (the app can tell whether demo shortcuts exist) but writable only by the project owner via
-- the SQL editor / service role — not even an in-app administrator can switch demo mode on.
grant select on public.app_settings to authenticated;
create policy app_settings_read on public.app_settings for select to authenticated using (true);

-- ---------------------------------------------------------------------- profiles
-- Private row: only the owner and administrators. Everyone else reads public_profiles (below).

grant select on public.profiles to authenticated;
grant update (full_name, phone, department, year, avatar_url, bio, gender) on public.profiles to authenticated;
create policy profiles_select_own_or_admin on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid() and account_status = 'active') with check (id = auth.uid());

create view public.public_profiles as
select
  p.id,
  p.full_name,
  p.role,
  case when coalesce(up.show_department, true) then p.department end as department,
  case when coalesce(up.show_department, true) then p.year end as year,
  p.avatar_url,
  p.bio,
  p.verification_status,
  p.rating_avg,
  p.rating_count,
  p.created_at as member_since,
  p.is_demo,
  (select count(*) from public.rides r where r.driver_id = p.id and r.status <> 'cancelled')::int as rides_offered,
  (select count(*) from public.ride_passengers rp where rp.passenger_id = p.id and rp.status in ('confirmed', 'boarded', 'dropped_off'))::int as rides_joined,
  (
    (select count(*) from public.rides r where r.driver_id = p.id and r.status = 'completed')
    + (select count(*) from public.ride_passengers rp join public.rides r on r.id = rp.ride_id
        where rp.passenger_id = p.id and rp.status = 'dropped_off' and r.status = 'completed')
  )::int as rides_completed,
  up.preferred_travel_time,
  up.preferred_ride_type,
  up.smoking,
  up.music
from public.profiles p
left join public.user_preferences up on up.user_id = p.id
where (p.account_status = 'active' or public.is_admin())
  and (public.is_verified() or public.is_admin() or p.id = auth.uid());

grant select on public.public_profiles to authenticated;

-- ------------------------------------------------------------------ verification

grant select on public.campus_verifications to authenticated;
create policy verifications_select_own_or_admin on public.campus_verifications for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
-- Writes happen only in functions (submit_manual_review, demo_verify_me, admin_set_verification)
-- and the auth trigger — a member can never mark themselves verified.

-- ------------------------------------------------------------------ preferences

grant select, update (preferred_travel_time, preferred_ride_type, gender_preference, gender_preference_enabled, smoking, music, show_department)
  on public.user_preferences to authenticated;
create policy preferences_select_own on public.user_preferences for select to authenticated using (user_id = auth.uid());
create policy preferences_update_own on public.user_preferences for update to authenticated
  using (user_id = auth.uid() and public.is_active_member()) with check (user_id = auth.uid());

-- ----------------------------------------------------- safety data (strictly own)

grant select, insert, update, delete on public.emergency_contacts to authenticated;
create policy emergency_select_own on public.emergency_contacts for select to authenticated using (user_id = auth.uid());
create policy emergency_insert_own on public.emergency_contacts for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member());
create policy emergency_update_own on public.emergency_contacts for update to authenticated
  using (user_id = auth.uid() and public.is_active_member()) with check (user_id = auth.uid());
create policy emergency_delete_own on public.emergency_contacts for delete to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.saved_places to authenticated;
create policy places_select_own on public.saved_places for select to authenticated using (user_id = auth.uid());
create policy places_insert_own on public.saved_places for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member());
create policy places_update_own on public.saved_places for update to authenticated
  using (user_id = auth.uid() and public.is_active_member()) with check (user_id = auth.uid());
create policy places_delete_own on public.saved_places for delete to authenticated using (user_id = auth.uid());

create or replace function public.limit_personal_rows() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'emergency_contacts' then
    if (select count(*) from public.emergency_contacts where user_id = new.user_id) >= 3 then
      raise exception 'You can save up to 3 emergency contacts.';
    end if;
    if not exists (select 1 from public.emergency_contacts where user_id = new.user_id) then new.is_primary := true; end if;
  elsif tg_table_name = 'saved_places' then
    if (select count(*) from public.saved_places where user_id = new.user_id) >= 10 then
      raise exception 'You can save up to 10 places.';
    end if;
  end if;
  return new;
end;
$$;
create trigger emergency_limit before insert on public.emergency_contacts for each row execute function public.limit_personal_rows();
create trigger places_limit before insert on public.saved_places for each row execute function public.limit_personal_rows();

-- ------------------------------------------------------------------------ rides
-- Visible: scheduled rides to verified members; any ride to its participants, requesters and admins.
-- Not insertable or deletable by clients (create_ride is the only way in). A driver can edit a few
-- harmless columns of their own *scheduled* ride; status, seats and ownership are not editable.

grant select on public.rides to authenticated;
grant update (notes, vehicle_label, smoking, music, gender_policy, auto_accept) on public.rides to authenticated;

create policy rides_select on public.rides for select to authenticated using (
  (status = 'scheduled' and public.is_verified())
  or driver_id = auth.uid()
  or public.is_ride_participant(id)
  or public.has_ride_request(id)
  or public.is_admin()
);
create policy rides_update_own_scheduled on public.rides for update to authenticated
  using (driver_id = auth.uid() and status = 'scheduled' and public.is_active_member())
  with check (driver_id = auth.uid() and status = 'scheduled');

grant select on public.ride_stops to authenticated;
create policy ride_stops_select on public.ride_stops for select to authenticated
  using (exists (select 1 from public.rides r where r.id = ride_id));

grant select on public.ride_requests to authenticated;
create policy requests_select on public.ride_requests for select to authenticated
  using (passenger_id = auth.uid() or public.is_ride_driver(ride_id) or public.is_admin());

grant select on public.ride_passengers to authenticated;
create policy passengers_select on public.ride_passengers for select to authenticated
  using (passenger_id = auth.uid() or public.is_ride_participant(ride_id) or public.is_admin());

grant select on public.ride_live_locations to authenticated;
create policy live_select on public.ride_live_locations for select to authenticated
  using (public.is_ride_participant(ride_id) or public.is_admin());

-- ---------------------------------------------------------------------- messages
-- Private to the driver and the thread's passenger — administrators included.

grant select on public.ride_messages to authenticated;
create policy messages_select on public.ride_messages for select to authenticated
  using (thread_user_id = auth.uid() or public.is_ride_driver(ride_id));

-- ---------------------------------------------------------------- notifications

grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_select_own on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_update_own on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------- ratings
-- Created through submit_rating() only (it checks the ride is completed and both people were on it).

grant select on public.ratings to authenticated;
create policy ratings_select on public.ratings for select to authenticated
  using (rater_id = auth.uid() or ratee_id = auth.uid() or public.is_admin());

create view public.public_reviews as
select
  r.id,
  r.ratee_id,
  r.stars,
  r.review,
  r.created_at,
  split_part(p.full_name, ' ', 1) || coalesce(' ' || left(nullif(split_part(p.full_name, ' ', 2), ''), 1) || '.', '') as rater_name,
  p.avatar_url as rater_avatar_url
from public.ratings r
join public.profiles p on p.id = r.rater_id
where r.review is not null and (public.is_verified() or public.is_admin());

grant select on public.public_reviews to authenticated;

-- ---------------------------------------------------------------------- reports

grant select on public.reports to authenticated;
grant insert (target_user_id, ride_id, category, details, reporter_id) on public.reports to authenticated;
create policy reports_select on public.reports for select to authenticated
  using (reporter_id = auth.uid() or public.is_admin());
create policy reports_insert_own on public.reports for insert to authenticated
  with check (
    reporter_id = auth.uid()
    and public.is_active_member()
    and status = 'open'
    and (target_user_id is not null or ride_id is not null)
    and target_user_id is distinct from auth.uid()
  );
-- Status changes go through admin_resolve_report().

grant select on public.audit_log to authenticated;
create policy audit_admin_only on public.audit_log for select to authenticated using (public.is_admin());

-- --------------------------------------------------------------------- storage
-- Profile photos: public read, but members can only write into their own folder.

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('avatars', 'avatars', true, 204800, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;

    execute $p$create policy avatars_insert_own on storage.objects for insert to authenticated
      with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy avatars_update_own on storage.objects for update to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy avatars_delete_own on storage.objects for delete to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
  end if;
end $$;
