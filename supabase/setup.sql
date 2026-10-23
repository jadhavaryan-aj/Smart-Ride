-- =============================================================================
-- SmartRide — complete database setup (GENERATED — do not edit; run `npm run db:bundle`)
--
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- It contains, in order: 20260101000000_schema.sql, 20260101000001_rls.sql, 20260101000002_functions.sql, 20260201000000_applications.sql, seed.sql.
-- Run it ONCE on a fresh project. To start over, use a new project (or drop the public tables first).
-- =============================================================================

do $guard$
begin
  if to_regclass('public.profiles') is not null then
    raise exception 'SmartRide is already installed in this project (public.profiles exists). Nothing was changed. Use a fresh project to run the full setup again.';
  end if;
end
$guard$;

-- #############################################################################
-- 20260101000000_schema.sql
-- #############################################################################

-- =============================================================================
-- SmartRide — schema
-- Run order: 20260101000000_schema.sql → 20260101000001_rls.sql → 20260101000002_functions.sql
--
-- Conventions
--   * UUID primary keys, created_at/updated_at on every table (updated_at kept by a trigger).
--   * Coordinates are double precision lat/lng, which is
--     PostGIS-compatible: add `geography(Point,4326)` generated columns + GiST indexes later without
--     changing the API (see "PostGIS upgrade path" in the README).
--   * Status/role columns are text + CHECK constraints (easy to evolve in migrations).
--   * Clients never write sensitive columns directly — see the RLS migration. All state changes that
--     involve more than one table go through SECURITY DEFINER functions.
-- =============================================================================

-- ---------------------------------------------------------------- configuration

create table public.app_settings (
  id boolean primary key default true check (id),
  -- When true, the demo verification shortcut and relaxed ride-start timing are allowed.
  -- MUST stay false in production.
  demo_mode boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.app_settings default values;

create table public.allowed_email_domains (
  domain text primary key check (domain = lower(domain) and domain !~ '\s')
);
insert into public.allowed_email_domains (domain) values ('vnrvjiet.in'), ('vnrvjiet.ac.in');

-- ------------------------------------------------------------------- identity

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 60),
  email text not null,
  phone text check (phone is null or phone ~ '^\+?[0-9 ]{10,15}$'),
  role text not null default 'student' check (role in ('student', 'faculty', 'staff', 'admin')),
  department text check (char_length(department) <= 80),
  year smallint check (year between 1 and 5),
  avatar_url text check (char_length(avatar_url) <= 300000),
  bio text check (char_length(bio) <= 280),
  gender text not null default 'undisclosed' check (gender in ('female', 'male', 'non_binary', 'undisclosed')),
  verification_status text not null default 'pending' check (verification_status in ('pending', 'verified', 'rejected')),
  account_status text not null default 'active' check (account_status in ('active', 'suspended')),
  rating_avg numeric(3, 2) not null default 0,
  rating_count integer not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profiles_role_idx on public.profiles (role);
create index profiles_verification_idx on public.profiles (verification_status, created_at desc);
create index profiles_created_idx on public.profiles (created_at desc);

create table public.campus_verifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  method text not null check (method in ('campus_email', 'manual_review', 'demo')),
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  email_domain text not null default '',
  is_campus_email boolean not null default false,
  review_requested boolean not null default false,
  student_id_ref text check (char_length(student_id_ref) <= 30),
  note text check (char_length(note) <= 300),
  rejection_reason text check (char_length(rejection_reason) <= 300),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index campus_verifications_status_idx on public.campus_verifications (status, review_requested);

create table public.user_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  preferred_travel_time text not null default 'morning' check (preferred_travel_time in ('early_morning', 'morning', 'afternoon', 'evening', 'flexible')),
  preferred_ride_type text not null default 'any' check (preferred_ride_type in ('car', 'bike', 'any')),
  gender_preference text not null default 'any' check (gender_preference in ('any', 'women_only')),
  gender_preference_enabled boolean not null default false,
  smoking text not null default 'no_smoking' check (smoking in ('no_smoking', 'no_preference')),
  music text not null default 'any' check (music in ('quiet', 'soft', 'any')),
  show_department boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  phone text not null check (phone ~ '^\+?[0-9 ]{10,15}$'),
  relationship text not null check (char_length(relationship) between 2 and 30),
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index emergency_contacts_user_idx on public.emergency_contacts (user_id);

create table public.saved_places (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  label text not null check (char_length(label) between 1 and 30),
  name text not null check (char_length(name) between 2 and 120),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index saved_places_user_idx on public.saved_places (user_id);

-- ---------------------------------------------------------------------- rides

create table public.rides (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.profiles (id) on delete cascade,
  origin_name text not null,
  origin_lat double precision not null check (origin_lat between -90 and 90),
  origin_lng double precision not null check (origin_lng between -180 and 180),
  destination_name text not null,
  destination_lat double precision not null check (destination_lat between -90 and 90),
  destination_lng double precision not null check (destination_lng between -180 and 180),
  departs_at timestamptz not null,
  duration_min integer not null check (duration_min between 1 and 300),
  distance_km numeric(6, 1) not null check (distance_km between 0.5 and 120),
  seats_total smallint not null check (seats_total between 1 and 6),
  seats_taken smallint not null default 0,
  seats_available smallint generated always as (seats_total - seats_taken) stored,
  vehicle_type text not null check (vehicle_type in ('car', 'bike')),
  vehicle_label text not null check (char_length(vehicle_label) between 2 and 60),
  smoking text not null default 'not_allowed' check (smoking in ('not_allowed', 'allowed')),
  music text not null default 'soft' check (music in ('quiet', 'soft', 'lively')),
  gender_policy text not null default 'anyone' check (gender_policy in ('anyone', 'women_only')),
  auto_accept boolean not null default false,
  recurrence jsonb not null default '{"kind":"none","days":[],"weeks":1}'::jsonb,
  series_id uuid,
  notes text check (char_length(notes) <= 240),
  status text not null default 'scheduled' check (status in ('scheduled', 'driver_arriving', 'boarding', 'started', 'in_progress', 'arriving', 'completed', 'cancelled')),
  cancel_reason text check (char_length(cancel_reason) <= 200),
  route_geometry jsonb,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rides_seats_taken_range check (seats_taken between 0 and seats_total),
  constraint rides_bike_single_seat check (vehicle_type <> 'bike' or seats_total = 1)
);
create index rides_departs_idx on public.rides (departs_at);
create index rides_status_departs_idx on public.rides (status, departs_at);
create index rides_driver_idx on public.rides (driver_id, departs_at desc);
create index rides_destination_idx on public.rides (destination_name, departs_at);
create index rides_origin_geo_idx on public.rides (origin_lat, origin_lng);
create index rides_series_idx on public.rides (series_id) where series_id is not null;

create table public.ride_stops (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides (id) on delete cascade,
  position smallint not null check (position >= 0),
  kind text not null check (kind in ('origin', 'stop', 'destination')),
  name text not null check (char_length(name) between 2 and 120),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  eta_offset_min integer not null default 0 check (eta_offset_min >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (ride_id, position)
);
create index ride_stops_ride_idx on public.ride_stops (ride_id, position);

create table public.ride_requests (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides (id) on delete cascade,
  passenger_id uuid not null references public.profiles (id) on delete cascade,
  seats smallint not null check (seats between 1 and 4),
  pickup_name text not null,
  pickup_lat double precision not null,
  pickup_lng double precision not null,
  pickup_kind text not null default 'stop' check (pickup_kind in ('stop', 'recommended', 'custom')),
  dropoff_name text not null,
  dropoff_lat double precision not null,
  dropoff_lng double precision not null,
  walk_distance_m integer not null default 0 check (walk_distance_m >= 0),
  detour_min integer not null default 0 check (detour_min >= 0),
  message text check (char_length(message) <= 240),
  match_score smallint check (match_score between 0 and 100),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'cancelled', 'expired')),
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index ride_requests_one_active_idx on public.ride_requests (ride_id, passenger_id) where status in ('pending', 'accepted');
create index ride_requests_ride_idx on public.ride_requests (ride_id, status);
create index ride_requests_passenger_idx on public.ride_requests (passenger_id, created_at desc);

create table public.ride_passengers (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides (id) on delete cascade,
  passenger_id uuid not null references public.profiles (id) on delete cascade,
  request_id uuid references public.ride_requests (id) on delete set null,
  seats smallint not null check (seats between 1 and 4),
  pickup_name text not null,
  pickup_lat double precision not null,
  pickup_lng double precision not null,
  dropoff_name text not null,
  dropoff_lat double precision not null,
  dropoff_lng double precision not null,
  status text not null default 'confirmed' check (status in ('confirmed', 'boarded', 'dropped_off', 'cancelled', 'no_show')),
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (ride_id, passenger_id)
);
create index ride_passengers_passenger_idx on public.ride_passengers (passenger_id, status);
create index ride_passengers_ride_idx on public.ride_passengers (ride_id, status);

create table public.ride_live_locations (
  ride_id uuid primary key references public.rides (id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  heading double precision not null default 0,
  progress_m integer not null default 0,
  remaining_m integer not null default 0,
  eta_min integer not null default 0,
  source text not null default 'gps' check (source in ('simulated', 'gps')),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------- engagement

create table public.ride_messages (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides (id) on delete cascade,
  -- Passenger half of a private driver↔passenger thread; the driver is implicit (rides.driver_id).
  thread_user_id uuid not null references public.profiles (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  read_by uuid[] not null default '{}',
  is_auto_reply boolean not null default false,
  created_at timestamptz not null default now()
);
create index ride_messages_thread_idx on public.ride_messages (ride_id, thread_user_id, created_at desc);
create index ride_messages_sender_idx on public.ride_messages (sender_id, created_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null check (type in ('ride_request', 'ride_accepted', 'ride_rejected', 'ride_cancelled', 'new_message', 'ride_starting_soon', 'passenger_joined', 'driver_approaching', 'ride_completed', 'verification_update', 'report_update')),
  title text not null,
  body text not null,
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

create table public.ratings (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides (id) on delete cascade,
  rater_id uuid not null references public.profiles (id) on delete cascade,
  ratee_id uuid not null references public.profiles (id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  punctuality smallint check (punctuality between 1 and 5),
  communication smallint check (communication between 1 and 5),
  driving smallint check (driving between 1 and 5),
  respect smallint check (respect between 1 and 5),
  review text check (char_length(review) <= 280),
  created_at timestamptz not null default now(),
  constraint ratings_not_self check (rater_id <> ratee_id),
  -- One rating per person per ride: prevents double-rating.
  unique (ride_id, rater_id, ratee_id)
);
create index ratings_ratee_idx on public.ratings (ratee_id, created_at desc);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  target_user_id uuid references public.profiles (id) on delete set null,
  ride_id uuid references public.rides (id) on delete set null,
  category text not null check (category in ('safety', 'harassment', 'reckless_driving', 'no_show', 'fake_profile', 'other')),
  details text not null check (char_length(details) between 10 and 1000),
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  -- Lets the admin queue sort "needs attention first" in one indexed ORDER BY.
  status_rank smallint generated always as (case status when 'open' then 0 when 'reviewing' then 1 when 'resolved' then 2 else 3 end) stored,
  resolution_note text check (char_length(resolution_note) <= 500),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
  -- "has a subject" is enforced when a report is filed (RLS insert policy), not as a table constraint:
  -- deleting a reported member nulls target_user_id and must not be blocked by an old report.
);
create index reports_status_idx on public.reports (status_rank, created_at desc);
create index reports_target_idx on public.reports (target_user_id) where target_user_id is not null;

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  target_id uuid,
  detail text,
  created_at timestamptz not null default now()
);
create index audit_log_created_idx on public.audit_log (created_at desc);

-- ------------------------------------------------------------------- triggers

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'app_settings', 'profiles', 'campus_verifications', 'user_preferences', 'emergency_contacts', 'saved_places',
    'rides', 'ride_stops', 'ride_requests', 'ride_passengers', 'reports'
  ] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', t || '_touch', t);
  end loop;
end $$;

-- New auth user → profile + pending verification + default preferences.
-- The role comes from sign-up metadata but is clamped: nobody can self-assign "admin".
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_domain text := lower(split_part(new.email, '@', 2));
  v_campus boolean;
  v_role text := coalesce(new.raw_user_meta_data ->> 'role', 'student');
  v_name text := left(btrim(coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1))), 60);
  v_phone text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'phone', '')), '');
begin
  v_campus := exists (select 1 from public.allowed_email_domains where domain = v_domain);
  if v_role not in ('student', 'faculty', 'staff') then v_role := 'student'; end if;
  if char_length(v_name) < 2 then v_name := 'New member'; end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9 ]{10,15}$' then v_phone := null; end if;

  insert into public.profiles (id, full_name, email, phone, role) values (new.id, v_name, new.email, v_phone, v_role);
  insert into public.campus_verifications (user_id, method, status, email_domain, is_campus_email)
    values (new.id, case when v_campus then 'campus_email' else 'manual_review' end, 'pending', v_domain, v_campus);
  insert into public.user_preferences (user_id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Confirming a campus email address is what verifies a member. Non-campus addresses stay pending
-- until an administrator reviews their ID.
create or replace function public.handle_user_confirmed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    update public.campus_verifications
       set status = 'verified', method = 'campus_email', reviewed_at = now()
     where user_id = new.id and is_campus_email and status = 'pending';
    if found then
      update public.profiles set verification_status = 'verified' where id = new.id;
      insert into public.notifications (user_id, type, title, body)
        values (new.id, 'verification_update', 'Campus account verified', 'You can now find rides, offer rides and message drivers.');
    end if;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users
  for each row execute function public.handle_user_confirmed();

-- Keep a member's rating aggregate in step with the ratings table (also when written by service role).
create or replace function public.refresh_rating_aggregate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles p
     set rating_count = s.cnt, rating_avg = coalesce(s.avg_stars, 0)
    from (select count(*)::int as cnt, round(avg(stars)::numeric, 2) as avg_stars from public.ratings where ratee_id = new.ratee_id) s
   where p.id = new.ratee_id;
  return new;
end;
$$;

create trigger ratings_aggregate after insert on public.ratings
  for each row execute function public.refresh_rating_aggregate();

-- Server-side rate limits (the browser-side limiter is only a courtesy).
create or replace function public.limit_message_rate() returns trigger language plpgsql as $$
begin
  if (select count(*) from public.ride_messages where sender_id = new.sender_id and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'You are doing that too quickly. Please wait a moment and try again.' using errcode = '53400';
  end if;
  return new;
end;
$$;

create trigger ride_messages_rate before insert on public.ride_messages
  for each row execute function public.limit_message_rate();

create or replace function public.limit_report_rate() returns trigger language plpgsql as $$
begin
  if (select count(*) from public.reports where reporter_id = new.reporter_id and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'You are doing that too quickly. Please wait a moment and try again.' using errcode = '53400';
  end if;
  return new;
end;
$$;

create trigger reports_rate before insert on public.reports
  for each row execute function public.limit_report_rate();

-- Tell administrators when a report arrives.
create or replace function public.notify_admins_of_report() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, type, title, body, data)
    select p.id, 'report_update', 'New safety report', 'A member filed a ' || replace(new.category, '_', ' ') || ' report.',
           jsonb_build_object('reportId', new.id)
      from public.profiles p where p.role = 'admin' and p.account_status = 'active';
  return new;
end;
$$;

create trigger reports_notify_admins after insert on public.reports
  for each row execute function public.notify_admins_of_report();

-- --------------------------------------------------------------------- realtime

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.notifications, public.ride_messages, public.rides, public.ride_requests,
      public.ride_passengers, public.ride_live_locations;
  end if;
end $$;

-- #############################################################################
-- 20260101000001_rls.sql
-- #############################################################################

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

-- #############################################################################
-- 20260101000002_functions.sql
-- #############################################################################

-- =============================================================================
-- SmartRide — server-side business logic (RPCs)
--
-- Everything that touches more than one table, or that a member must not be able to fake, lives
-- here as a SECURITY DEFINER function. Each one:
--   * identifies the caller from auth.uid() (never from an argument),
--   * re-checks authorisation and state on the server,
--   * locks the ride row before touching seat counts, so concurrent requests cannot oversell a ride,
--   * raises errors with a stable SQLSTATE the frontend maps to friendly messages:
--       28000 not signed in · 42501 not allowed · P0002 not found · P0001 validation / conflict
--       53400 rate limited
--
-- The rules mirror src/lib/permissions.ts, which the demo backend uses; tests/db/rls.test.ts runs
-- these functions against a real Postgres to prove they behave the same.
-- =============================================================================

alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- ------------------------------------------------------------------ small helpers

create or replace function public._demo_mode() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select demo_mode from public.app_settings where id), false);
$$;

-- Strip control characters, trim and cap length. Empty strings become NULL.
create or replace function public._clean(p text, p_max integer default 500) returns text
language sql immutable as $$
  select nullif(left(btrim(regexp_replace(coalesce(p, ''), '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]', '', 'g')), p_max), '');
$$;

-- Same, and collapse whitespace so a "line" stays one line.
create or replace function public._clean_line(p text, p_max integer default 120) returns text
language sql immutable as $$
  select nullif(left(btrim(regexp_replace(regexp_replace(coalesce(p, ''), '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]', '', 'g'), '\s+', ' ', 'g')), p_max), '');
$$;

create or replace function public.haversine_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ));
$$;

create or replace function public._first_name(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select nullif(split_part(regexp_replace(full_name, '^(dr|prof)\.?\s+', '', 'i'), ' ', 1), '') from public.profiles where id = p_user),
    'Someone'
  );
$$;

create or replace function public._fmt_time(p_ts timestamptz) returns text
language sql stable as $$
  select ltrim(to_char(p_ts at time zone 'Asia/Kolkata', 'HH12:MI AM'), '0');
$$;

create or replace function public._route_label(p_ride public.rides) returns text
language sql immutable as $$
  select p_ride.origin_name || ' → ' || p_ride.destination_name;
$$;

create or replace function public._notify(p_user uuid, p_type text, p_title text, p_body text, p_data jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, type, title, body, data) values (p_user, p_type, p_title, p_body, coalesce(p_data, '{}'::jsonb));
$$;

create or replace function public._audit(p_actor uuid, p_action text, p_target uuid, p_detail text)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_id, action, target_id, detail) values (p_actor, p_action, p_target, p_detail);
$$;

-- The signed-in member, or an error. `p_verified` additionally requires campus verification.
create or replace function public._require_user(p_verified boolean default true) returns public.profiles
language plpgsql stable security definer set search_path = public as $$
declare
  v_me public.profiles;
begin
  if auth.uid() is null then
    raise exception 'Please sign in to continue.' using errcode = '28000';
  end if;
  select * into v_me from public.profiles where id = auth.uid();
  if not found then
    raise exception 'Please sign in to continue.' using errcode = '28000';
  end if;
  if v_me.account_status <> 'active' then
    raise exception 'Your account is suspended. Contact campus support.' using errcode = '42501';
  end if;
  if p_verified and v_me.verification_status <> 'verified' then
    raise exception 'Verify your campus account to continue.' using errcode = '42501';
  end if;
  return v_me;
end;
$$;

create or replace function public._require_admin() returns public.profiles
language plpgsql stable security definer set search_path = public as $$
declare
  v_me public.profiles;
begin
  v_me := public._require_user(false);
  if v_me.role <> 'admin' then
    raise exception 'This area is for administrators only.' using errcode = '42501';
  end if;
  return v_me;
end;
$$;

-- Seats held by confirmed / boarded / completed passengers (the source of truth for availability).
create or replace function public._seats_held(p_ride uuid) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(sum(seats), 0)::int from public.ride_passengers
   where ride_id = p_ride and status in ('confirmed', 'boarded', 'dropped_off');
$$;

-- ------------------------------------------------------------------ verification

create or replace function public.submit_manual_review(p_student_id_ref text, p_note text default null)
returns public.campus_verifications
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_ref text := public._clean_line(p_student_id_ref, 30);
  v_row public.campus_verifications;
begin
  v_me := public._require_user(false);
  if v_me.verification_status = 'verified' then
    raise exception 'Your account is already verified.' using errcode = 'P0001';
  end if;
  if v_ref is null or char_length(v_ref) < 4 or v_ref !~ '^[A-Za-z0-9/_-]+$' then
    raise exception 'Enter your roll number or employee ID (letters, numbers, / _ - only).' using errcode = 'P0001';
  end if;

  update public.campus_verifications
     set method = 'manual_review', status = 'pending', review_requested = true,
         student_id_ref = v_ref, note = public._clean(p_note, 300), rejection_reason = null
   where user_id = v_me.id
   returning * into v_row;
  update public.profiles set verification_status = 'pending' where id = v_me.id;
  return v_row;
end;
$$;

-- Development shortcut. Refuses to run unless an operator switched demo mode on in app_settings.
create or replace function public.demo_verify_me() returns public.campus_verifications
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_row public.campus_verifications;
begin
  if not public._demo_mode() then
    raise exception 'Demo verification is disabled on this project.' using errcode = '42501';
  end if;
  v_me := public._require_user(false);
  update public.campus_verifications
     set method = 'demo', status = 'verified', review_requested = false, rejection_reason = null, reviewed_at = now()
   where user_id = v_me.id
   returning * into v_row;
  update public.profiles set verification_status = 'verified' where id = v_me.id;
  perform public._notify(v_me.id, 'verification_update', 'Campus account verified', 'You can now find rides, offer rides and message drivers.');
  return v_row;
end;
$$;

-- ----------------------------------------------------------------------- rides

-- p_ride keys: vehicle_type, vehicle_label, seats_total, auto_accept,
--              smoking, music, gender_policy, notes, distance_km, duration_min, recurrence
-- p_stops:     ordered array of {name, lat, lng, eta_offset_min}; first = origin, last = destination
-- p_departures: one timestamp per occurrence (the client expands recurrence); >1 creates a series
create or replace function public.create_ride(p_ride jsonb, p_stops jsonb, p_departures timestamptz[])
returns uuid[]
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_vehicle text;
  v_seats integer;
  v_distance numeric;
  v_duration integer;
  v_label text;
  v_notes text;
  v_smoking text;
  v_music text;
  v_policy text;
  v_auto boolean;
  v_recurrence jsonb;
  v_rec_kind text;
  v_departures timestamptz[];
  v_dep timestamptz;
  v_count integer;
  v_stop jsonb;
  v_clean jsonb := '[]'::jsonb;
  v_n integer;
  v_idx integer := 0;
  v_name text;
  v_lat double precision;
  v_lng double precision;
  v_eta integer;
  v_prev_eta integer := 0;
  v_kind text;
  v_first jsonb;
  v_last jsonb;
  v_series uuid;
  v_ride_id uuid;
  v_ids uuid[] := '{}';
  v_clash public.rides;
begin
  v_me := public._require_user(true);

  if p_ride is null or jsonb_typeof(p_ride) <> 'object' or p_stops is null or jsonb_typeof(p_stops) <> 'array' then
    raise exception 'Some ride details are missing.' using errcode = 'P0001';
  end if;

  begin
    v_vehicle := p_ride ->> 'vehicle_type';
    v_seats := (p_ride ->> 'seats_total')::integer;
    v_distance := (p_ride ->> 'distance_km')::numeric;
    v_duration := (p_ride ->> 'duration_min')::integer;
    v_auto := coalesce((p_ride ->> 'auto_accept')::boolean, false);
  exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then
    raise exception 'Some ride details are invalid.' using errcode = 'P0001';
  end;

  v_label := public._clean_line(p_ride ->> 'vehicle_label', 60);
  v_notes := public._clean(p_ride ->> 'notes', 240);
  v_smoking := coalesce(p_ride ->> 'smoking', 'not_allowed');
  v_music := coalesce(p_ride ->> 'music', 'soft');
  v_policy := coalesce(p_ride ->> 'gender_policy', 'anyone');

  if v_vehicle is null or v_vehicle not in ('car', 'bike') then
    raise exception 'Choose a car or a bike.' using errcode = 'P0001';
  end if;
  if v_seats is null or v_seats < 1 or v_seats > (case when v_vehicle = 'bike' then 1 else 6 end) then
    raise exception 'That number of seats is not available for this vehicle.' using errcode = 'P0001';
  end if;
  if v_distance is null or v_distance < 0.5 or v_distance > 120 or v_duration is null or v_duration < 1 or v_duration > 300 then
    raise exception 'The route distance or duration looks wrong.' using errcode = 'P0001';
  end if;
  if v_label is null or char_length(v_label) < 2 then
    raise exception 'Add your vehicle details (for example "White Swift").' using errcode = 'P0001';
  end if;
  if v_smoking not in ('not_allowed', 'allowed') or v_music not in ('quiet', 'soft', 'lively') or v_policy not in ('anyone', 'women_only') then
    raise exception 'Some ride preferences are invalid.' using errcode = 'P0001';
  end if;
  if v_policy = 'women_only' and v_me.gender <> 'female' then
    raise exception 'Women-only rides can only be offered by drivers who identify as women. Update your profile first.' using errcode = 'P0001';
  end if;

  -- recurrence is stored for display; the departures array is what actually gets created
  v_recurrence := coalesce(p_ride -> 'recurrence', '{}'::jsonb);
  v_rec_kind := case when jsonb_typeof(v_recurrence) = 'object' then coalesce(v_recurrence ->> 'kind', 'none') else 'none' end;
  if v_rec_kind not in ('none', 'weekdays', 'selected', 'weekly') then v_rec_kind := 'none'; end if;
  v_recurrence := jsonb_build_object(
    'kind', v_rec_kind,
    'days', case when v_rec_kind = 'selected' and jsonb_typeof(v_recurrence -> 'days') = 'array' then v_recurrence -> 'days' else '[]'::jsonb end,
    'weeks', case when v_rec_kind = 'none' then 1 else least(4, greatest(1, coalesce((v_recurrence ->> 'weeks')::integer, 1))) end
  );

  -- departures
  select coalesce(array_agg(distinct d order by d), '{}') into v_departures from unnest(coalesce(p_departures, '{}')) d;
  v_count := coalesce(cardinality(v_departures), 0);
  if v_count < 1 or v_count > 20 then
    raise exception 'Choose between 1 and 20 departures.' using errcode = 'P0001';
  end if;
  foreach v_dep in array v_departures loop
    if v_dep < now() + interval '10 minutes' then
      raise exception 'Departure must be at least 10 minutes from now.' using errcode = 'P0001';
    end if;
    if v_dep > now() + interval '180 days' then
      raise exception 'You can publish rides up to 6 months ahead.' using errcode = 'P0001';
    end if;
  end loop;

  -- stops: origin, up to 4 intermediate stops, destination
  v_n := jsonb_array_length(p_stops);
  if v_n < 2 or v_n > 6 then
    raise exception 'A route needs an origin, a destination and at most 4 stops in between.' using errcode = 'P0001';
  end if;
  for v_stop in select value from jsonb_array_elements(p_stops) loop
    begin
      v_name := public._clean_line(v_stop ->> 'name', 120);
      v_lat := (v_stop ->> 'lat')::double precision;
      v_lng := (v_stop ->> 'lng')::double precision;
      v_eta := coalesce((v_stop ->> 'eta_offset_min')::integer, 0);
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'One of the stops is invalid.' using errcode = 'P0001';
    end;
    if v_name is null or char_length(v_name) < 2 or v_lat is null or v_lng is null
       or v_lat not between -90 and 90 or v_lng not between -180 and 180 then
      raise exception 'One of the stops is invalid.' using errcode = 'P0001';
    end if;
    v_kind := case when v_idx = 0 then 'origin' when v_idx = v_n - 1 then 'destination' else 'stop' end;
    v_eta := case v_kind when 'origin' then 0 when 'destination' then v_duration else least(v_duration, greatest(v_prev_eta, v_eta)) end;
    v_prev_eta := v_eta;
    v_clean := v_clean || jsonb_build_object('name', v_name, 'lat', v_lat, 'lng', v_lng, 'kind', v_kind, 'position', v_idx, 'eta', v_eta);
    v_idx := v_idx + 1;
  end loop;
  v_first := v_clean -> 0;
  v_last := v_clean -> (v_n - 1);
  if public.haversine_m((v_first ->> 'lat')::double precision, (v_first ->> 'lng')::double precision,
                        (v_last ->> 'lat')::double precision, (v_last ->> 'lng')::double precision) < 800 then
    raise exception 'Origin and destination are too close together for a shared ride.' using errcode = 'P0001';
  end if;

  -- load limits and double-booking
  if (select count(*) from public.rides where driver_id = v_me.id and status = 'scheduled') + v_count > 40 then
    raise exception 'You have a lot of upcoming rides already. Cancel a few before publishing more.' using errcode = 'P0001';
  end if;
  foreach v_dep in array v_departures loop
    select * into v_clash from public.rides
     where driver_id = v_me.id and status = 'scheduled'
       and abs(extract(epoch from (departs_at - v_dep))) < 45 * 60
     limit 1;
    if found then
      raise exception 'You already have a ride (%) departing around that time. Pick a time at least 45 minutes apart.', public._route_label(v_clash)
        using errcode = 'P0001';
    end if;
  end loop;

  v_series := case when v_count > 1 then gen_random_uuid() end;
  foreach v_dep in array v_departures loop
    insert into public.rides (
      driver_id, origin_name, origin_lat, origin_lng, destination_name, destination_lat, destination_lng,
      departs_at, duration_min, distance_km, seats_total, vehicle_type, vehicle_label,
      smoking, music, gender_policy, auto_accept, recurrence, series_id, notes, is_demo
    ) values (
      v_me.id, v_first ->> 'name', (v_first ->> 'lat')::double precision, (v_first ->> 'lng')::double precision,
      v_last ->> 'name', (v_last ->> 'lat')::double precision, (v_last ->> 'lng')::double precision,
      v_dep, v_duration, round(v_distance, 1), v_seats, v_vehicle, v_label,
      v_smoking, v_music, v_policy, v_auto, v_recurrence, v_series, v_notes, v_me.is_demo
    ) returning id into v_ride_id;

    insert into public.ride_stops (ride_id, position, kind, name, lat, lng, eta_offset_min)
      select v_ride_id, (s ->> 'position')::int, s ->> 'kind', s ->> 'name', (s ->> 'lat')::double precision, (s ->> 'lng')::double precision, (s ->> 'eta')::int
        from jsonb_array_elements(v_clean) s;
    v_ids := v_ids || v_ride_id;
  end loop;
  return v_ids;
end;
$$;

-- ----------------------------------------------------------- ride state helpers

-- Cancel one ride and everyone's stake in it.
create or replace function public._cancel_ride_record(p_ride public.rides, p_reason text, p_notify_driver boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_label text := public._route_label(p_ride);
  v_when text := public._fmt_time(p_ride.departs_at);
  v_driver text := public._first_name(p_ride.driver_id);
begin
  update public.rides set status = 'cancelled', cancel_reason = p_reason, seats_taken = 0 where id = p_ride.id;

  for r in
    update public.ride_passengers set status = 'cancelled'
     where ride_id = p_ride.id and status in ('confirmed', 'boarded')
     returning passenger_id
  loop
    perform public._notify(r.passenger_id, 'ride_cancelled', 'Ride cancelled',
      v_driver || ' cancelled the ' || v_when || ' ride on ' || v_label || '.' || case when p_reason is not null then ' Reason: ' || p_reason else '' end,
      jsonb_build_object('rideId', p_ride.id));
  end loop;

  for r in
    update public.ride_requests set status = 'cancelled', responded_at = now()
     where ride_id = p_ride.id and status = 'pending'
     returning passenger_id
  loop
    perform public._notify(r.passenger_id, 'ride_cancelled', 'Ride cancelled',
      'The ' || v_when || ' ride on ' || v_label || ' was cancelled.', jsonb_build_object('rideId', p_ride.id));
  end loop;

  if p_notify_driver then
    perform public._notify(p_ride.driver_id, 'ride_cancelled', 'Ride cancelled',
      'Your ' || v_when || ' ride on ' || v_label || ' was cancelled.', jsonb_build_object('rideId', p_ride.id));
  end if;
end;
$$;

create or replace function public._complete_ride_record(p_ride public.rides) returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_label text := public._route_label(p_ride);
begin
  update public.rides set status = 'completed' where id = p_ride.id;
  perform public._notify(p_ride.driver_id, 'ride_completed', 'How was your ride?',
    'Rate your ' || v_label || ' ride to help keep SmartRide trustworthy.', jsonb_build_object('rideId', p_ride.id));
  for r in
    update public.ride_passengers set status = 'dropped_off'
     where ride_id = p_ride.id and status in ('confirmed', 'boarded')
     returning passenger_id
  loop
    perform public._notify(r.passenger_id, 'ride_completed', 'How was your ride?',
      'Rate your ' || v_label || ' ride to help keep SmartRide trustworthy.', jsonb_build_object('rideId', p_ride.id));
  end loop;
end;
$$;

-- Accept a request: seat accounting, passenger row, notifications. Caller has locked the ride and checked permissions.
create or replace function public._confirm_passenger(p_ride public.rides, p_request public.ride_requests) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_free integer := p_ride.seats_total - public._seats_held(p_ride.id);
  v_held integer;
  r record;
  v_label text := public._route_label(p_ride);
  v_when text := public._fmt_time(p_ride.departs_at);
begin
  if p_request.seats > v_free then
    raise exception 'Not enough seats left for that request.' using errcode = 'P0001';
  end if;

  update public.ride_requests set status = 'accepted', responded_at = now() where id = p_request.id;

  insert into public.ride_passengers (ride_id, passenger_id, request_id, seats, pickup_name, pickup_lat, pickup_lng,
                                      dropoff_name, dropoff_lat, dropoff_lng, status, joined_at)
    values (p_ride.id, p_request.passenger_id, p_request.id, p_request.seats, p_request.pickup_name, p_request.pickup_lat, p_request.pickup_lng,
            p_request.dropoff_name, p_request.dropoff_lat, p_request.dropoff_lng, 'confirmed', now())
    on conflict (ride_id, passenger_id) do update
      set request_id = excluded.request_id, seats = excluded.seats, pickup_name = excluded.pickup_name,
          pickup_lat = excluded.pickup_lat, pickup_lng = excluded.pickup_lng, dropoff_name = excluded.dropoff_name,
          dropoff_lat = excluded.dropoff_lat, dropoff_lng = excluded.dropoff_lng,
          status = 'confirmed', joined_at = now();

  v_held := public._seats_held(p_ride.id);
  update public.rides set seats_taken = v_held where id = p_ride.id;

  perform public._notify(p_request.passenger_id, 'ride_accepted', 'Ride confirmed',
    public._first_name(p_ride.driver_id) || ' accepted your request for ' || v_label || ' at ' || v_when || '.',
    jsonb_build_object('rideId', p_ride.id, 'requestId', p_request.id));
  perform public._notify(p_ride.driver_id, 'passenger_joined', 'Passenger confirmed',
    public._first_name(p_request.passenger_id) || ' joined your ' || v_when || ' ride (' || p_request.seats || case when p_request.seats = 1 then ' seat)' else ' seats)' end || '.',
    jsonb_build_object('rideId', p_ride.id, 'requestId', p_request.id));

  -- A full ride can no longer honour the remaining pending requests.
  if p_ride.seats_total - v_held <= 0 then
    for r in
      update public.ride_requests set status = 'expired', responded_at = now()
       where ride_id = p_ride.id and status = 'pending'
       returning id, passenger_id
    loop
      perform public._notify(r.passenger_id, 'ride_rejected', 'Ride filled up',
        'The ' || v_when || ' ride on ' || v_label || ' is now full.', jsonb_build_object('rideId', p_ride.id, 'requestId', r.id));
    end loop;
  end if;
end;
$$;

-- Move a ride to a lifecycle stage and fire the side effects passengers care about.
create or replace function public._apply_ride_status(p_ride public.rides, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_label text := public._route_label(p_ride);
begin
  if p_status = 'completed' then
    perform public._complete_ride_record(p_ride);
    return;
  end if;

  update public.rides set status = p_status where id = p_ride.id;

  if p_status = 'driver_arriving' then
    -- Seed the live position at the origin; the driver's device (or the simulation) takes over from here.
    -- Back-dated a couple of seconds so the driver's first real publish is not caught by the rate limit.
    insert into public.ride_live_locations (ride_id, lat, lng, heading, progress_m, remaining_m, eta_min, source, updated_at)
      values (p_ride.id, p_ride.origin_lat, p_ride.origin_lng, 0, 0, round(p_ride.distance_km * 1000)::int, p_ride.duration_min, 'simulated', now() - interval '2 seconds')
      on conflict (ride_id) do update
        set lat = excluded.lat, lng = excluded.lng, heading = 0, progress_m = 0, remaining_m = excluded.remaining_m,
            eta_min = excluded.eta_min, source = 'simulated', updated_at = now() - interval '2 seconds';
    for r in select passenger_id from public.ride_passengers where ride_id = p_ride.id and status in ('confirmed', 'boarded') loop
      perform public._notify(r.passenger_id, 'driver_approaching', 'Your driver is on the way',
        v_label || ' — track the ride live.', jsonb_build_object('rideId', p_ride.id));
    end loop;
  elsif p_status = 'boarding' then
    for r in select passenger_id from public.ride_passengers where ride_id = p_ride.id and status in ('confirmed', 'boarded') loop
      perform public._notify(r.passenger_id, 'driver_approaching', 'Your driver has arrived',
        'Head to the pickup point and check the vehicle before boarding.', jsonb_build_object('rideId', p_ride.id));
    end loop;
  elsif p_status = 'started' then
    update public.ride_passengers set status = 'boarded' where ride_id = p_ride.id and status = 'confirmed';
  end if;
end;
$$;

-- --------------------------------------------------------------------- requests

create or replace function public.request_ride(
  p_ride_id uuid,
  p_seats integer,
  p_pickup jsonb,
  p_pickup_kind text default 'stop',
  p_walk_distance_m integer default 0,
  p_detour_min integer default 0,
  p_message text default null,
  p_match_score integer default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_ride public.rides;
  v_req public.ride_requests;
  v_driver public.profiles;
  v_name text;
  v_lat double precision;
  v_lng double precision;
  v_confirmed boolean := false;
begin
  v_me := public._require_user(true);

  if (select count(*) from public.ride_requests where passenger_id = v_me.id and created_at > now() - interval '1 minute') >= 8 then
    raise exception 'You are doing that too quickly. Please wait a moment and try again.' using errcode = '53400';
  end if;
  if p_seats is null or p_seats < 1 or p_seats > 4 then
    raise exception 'Choose between 1 and 4 seats.' using errcode = 'P0001';
  end if;
  if p_pickup_kind not in ('stop', 'recommended', 'custom') then
    raise exception 'Invalid pickup type.' using errcode = 'P0001';
  end if;
  begin
    v_name := public._clean_line(p_pickup ->> 'name', 120);
    v_lat := (p_pickup ->> 'lat')::double precision;
    v_lng := (p_pickup ->> 'lng')::double precision;
  exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then
    raise exception 'Choose a valid pickup point.' using errcode = 'P0001';
  end;
  if v_name is null or v_lat is null or v_lng is null or v_lat not between -90 and 90 or v_lng not between -180 and 180 then
    raise exception 'Choose a valid pickup point.' using errcode = 'P0001';
  end if;

  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found then
    raise exception 'That ride was not found.' using errcode = 'P0002';
  end if;
  if v_ride.driver_id = v_me.id then
    raise exception 'You cannot join your own ride.' using errcode = '42501';
  end if;
  if v_ride.status <> 'scheduled' then
    raise exception 'This ride is no longer accepting passengers.' using errcode = '42501';
  end if;
  if v_ride.gender_policy = 'women_only' and v_me.gender <> 'female' then
    raise exception 'This ride is set to women passengers only.' using errcode = '42501';
  end if;
  if v_ride.departs_at < now() then
    raise exception 'This ride has already left.' using errcode = 'P0001';
  end if;
  select * into v_driver from public.profiles where id = v_ride.driver_id;
  if v_driver.account_status <> 'active' then
    raise exception 'This ride is no longer available.' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.ride_requests where ride_id = v_ride.id and passenger_id = v_me.id and status in ('pending', 'accepted'))
     or exists (select 1 from public.ride_passengers where ride_id = v_ride.id and passenger_id = v_me.id and status in ('confirmed', 'boarded')) then
    raise exception 'You have already requested or joined this ride.' using errcode = 'P0001';
  end if;
  if v_ride.seats_total - public._seats_held(v_ride.id) < p_seats then
    raise exception 'Not enough seats left on this ride.' using errcode = 'P0001';
  end if;

  insert into public.ride_requests (ride_id, passenger_id, seats, pickup_name, pickup_lat, pickup_lng, pickup_kind,
                                    dropoff_name, dropoff_lat, dropoff_lng, walk_distance_m, detour_min, message, match_score)
    values (v_ride.id, v_me.id, p_seats, v_name, v_lat, v_lng, p_pickup_kind,
            v_ride.destination_name, v_ride.destination_lat, v_ride.destination_lng,
            greatest(0, coalesce(p_walk_distance_m, 0)), greatest(0, coalesce(p_detour_min, 0)),
            public._clean(p_message, 240), case when p_match_score between 0 and 100 then p_match_score end)
    returning * into v_req;

  if v_ride.auto_accept then
    perform public._confirm_passenger(v_ride, v_req);
    v_confirmed := true;
  else
    perform public._notify(v_ride.driver_id, 'ride_request', 'New ride request',
      public._first_name(v_me.id) || ' wants to join your ' || public._fmt_time(v_ride.departs_at) || ' ride ('
        || p_seats || case when p_seats = 1 then ' seat' else ' seats' end || ') from ' || v_name || '.',
      jsonb_build_object('rideId', v_ride.id, 'requestId', v_req.id));
  end if;

  select * into v_req from public.ride_requests where id = v_req.id;
  return jsonb_build_object('request', to_jsonb(v_req), 'confirmed', v_confirmed);
end;
$$;

create or replace function public.respond_to_request(p_request_id uuid, p_decision text) returns public.ride_requests
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_req public.ride_requests;
  v_ride public.rides;
begin
  v_me := public._require_user(true);
  if p_decision not in ('accept', 'reject') then
    raise exception 'Choose accept or reject.' using errcode = 'P0001';
  end if;

  select r.* into v_ride from public.rides r where r.id = (select ride_id from public.ride_requests where id = p_request_id) for update;
  if not found then
    raise exception 'That request was not found.' using errcode = 'P0002';
  end if;
  select * into v_req from public.ride_requests where id = p_request_id for update;

  if v_ride.driver_id <> v_me.id then
    raise exception 'Only the driver can respond to requests.' using errcode = '42501';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'This request has already been handled.' using errcode = '42501';
  end if;
  if v_ride.status <> 'scheduled' then
    raise exception 'This ride has already started or finished.' using errcode = 'P0001';
  end if;

  if p_decision = 'accept' then
    if v_ride.seats_total - public._seats_held(v_ride.id) < v_req.seats then
      raise exception 'Not enough seats left for % request.', public._first_name(v_req.passenger_id) || '''s' using errcode = 'P0001';
    end if;
    perform public._confirm_passenger(v_ride, v_req);
  else
    update public.ride_requests set status = 'rejected', responded_at = now() where id = v_req.id;
    perform public._notify(v_req.passenger_id, 'ride_rejected', 'Request declined',
      public._first_name(v_ride.driver_id) || ' couldn’t take you on the ' || public._fmt_time(v_ride.departs_at) || ' ride. Try another match.',
      jsonb_build_object('rideId', v_ride.id, 'requestId', v_req.id));
  end if;

  select * into v_req from public.ride_requests where id = v_req.id;
  return v_req;
end;
$$;

create or replace function public.cancel_request(p_request_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_req public.ride_requests;
begin
  v_me := public._require_user(false);
  select * into v_req from public.ride_requests where id = p_request_id for update;
  if not found then
    raise exception 'That request was not found.' using errcode = 'P0002';
  end if;
  if v_req.passenger_id <> v_me.id then
    raise exception 'You can only cancel your own request.' using errcode = '42501';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'This request has already been handled.' using errcode = 'P0001';
  end if;
  update public.ride_requests set status = 'cancelled', responded_at = now() where id = v_req.id;
end;
$$;

create or replace function public.leave_ride(p_ride_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_ride public.rides;
  v_pass public.ride_passengers;
begin
  v_me := public._require_user(false);
  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found then
    raise exception 'That ride was not found.' using errcode = 'P0002';
  end if;
  select * into v_pass from public.ride_passengers where ride_id = p_ride_id and passenger_id = v_me.id and status = 'confirmed';
  if not found then
    raise exception 'You are not a confirmed passenger on this ride.' using errcode = 'P0001';
  end if;
  if v_ride.status <> 'scheduled' then
    raise exception 'You can only leave a ride before it starts.' using errcode = 'P0001';
  end if;

  update public.ride_passengers set status = 'cancelled' where id = v_pass.id;
  update public.ride_requests set status = 'cancelled' where id = v_pass.request_id;
  update public.rides set seats_taken = public._seats_held(v_ride.id) where id = v_ride.id;
  perform public._notify(v_ride.driver_id, 'ride_cancelled', 'A passenger cancelled',
    public._first_name(v_me.id) || ' left your ' || public._fmt_time(v_ride.departs_at) || ' ride on ' || public._route_label(v_ride) || '. '
      || v_pass.seats || case when v_pass.seats = 1 then ' seat' else ' seats' end || ' freed up.',
    jsonb_build_object('rideId', v_ride.id));
end;
$$;

create or replace function public.cancel_ride(p_ride_id uuid, p_scope text default 'single', p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_ride public.rides;
  v_target public.rides;
  v_reason text := public._clean(p_reason, 200);
begin
  v_me := public._require_user(false);
  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found then
    raise exception 'That ride was not found.' using errcode = 'P0002';
  end if;
  if v_ride.driver_id <> v_me.id then
    raise exception 'Only the driver can change this ride.' using errcode = '42501';
  end if;
  if v_ride.status in ('completed', 'cancelled') then
    raise exception 'This ride is already finished.' using errcode = '42501';
  end if;
  if v_ride.status not in ('scheduled', 'driver_arriving', 'boarding') then
    raise exception 'A ride in progress cannot be cancelled. Complete it or contact support.' using errcode = '42501';
  end if;

  if p_scope = 'series' and v_ride.series_id is not null then
    for v_target in
      select * from public.rides
       where series_id = v_ride.series_id and status = 'scheduled' and departs_at >= v_ride.departs_at
       order by departs_at for update
    loop
      perform public._cancel_ride_record(v_target, v_reason, false);
    end loop;
  else
    perform public._cancel_ride_record(v_ride, v_reason, false);
  end if;
end;
$$;

create or replace function public.advance_ride(p_ride_id uuid, p_status text) returns public.rides
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_ride public.rides;
  v_allowed boolean;
begin
  v_me := public._require_user(true);
  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found then
    raise exception 'That ride was not found.' using errcode = 'P0002';
  end if;
  if v_ride.driver_id <> v_me.id then
    raise exception 'Only the driver can update the ride status.' using errcode = '42501';
  end if;
  if v_ride.status in ('completed', 'cancelled') then
    raise exception 'This ride is already finished.' using errcode = '42501';
  end if;
  if p_status = 'cancelled' then
    raise exception 'Use cancel to cancel a ride.' using errcode = 'P0001';
  end if;

  v_allowed := case v_ride.status
    when 'scheduled' then p_status = 'driver_arriving'
    when 'driver_arriving' then p_status = 'boarding'
    when 'boarding' then p_status = 'started'
    when 'started' then p_status in ('in_progress', 'completed')
    when 'in_progress' then p_status in ('arriving', 'completed')
    when 'arriving' then p_status = 'completed'
    else false
  end;
  if not coalesce(v_allowed, false) then
    raise exception 'That step is not available right now.' using errcode = 'P0001';
  end if;

  -- A ride can only be started shortly before it is due (demo projects skip this so a demo can run any time).
  if v_ride.status = 'scheduled' and not public._demo_mode() and now() < v_ride.departs_at - interval '60 minutes' then
    raise exception 'You can start this ride up to an hour before its departure time.' using errcode = 'P0001';
  end if;

  perform public._apply_ride_status(v_ride, p_status);
  select * into v_ride from public.rides where id = v_ride.id;
  return v_ride;
end;
$$;

-- ----------------------------------------------------------------- live location

create or replace function public.publish_live_location(
  p_ride_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_heading double precision default 0,
  p_progress_m integer default 0,
  p_remaining_m integer default 0,
  p_eta_min integer default 0,
  p_source text default 'gps'
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_ride public.rides;
  v_last timestamptz;
  r record;
begin
  v_me := public._require_user(true);
  select * into v_ride from public.rides where id = p_ride_id;
  if not found then
    raise exception 'That ride was not found.' using errcode = 'P0002';
  end if;
  if v_ride.driver_id <> v_me.id then
    raise exception 'Only the driver can share live location.' using errcode = '42501';
  end if;
  if v_ride.status not in ('driver_arriving', 'boarding', 'started', 'in_progress', 'arriving') then
    raise exception 'Live location is only shared during an active ride.' using errcode = '42501';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180
     or p_source not in ('simulated', 'gps') then
    raise exception 'That location is invalid.' using errcode = 'P0001';
  end if;

  select updated_at into v_last from public.ride_live_locations where ride_id = p_ride_id;
  if v_last is not null and v_last > now() - interval '500 milliseconds' then
    raise exception 'You are doing that too quickly. Please wait a moment and try again.' using errcode = '53400';
  end if;

  insert into public.ride_live_locations (ride_id, lat, lng, heading, progress_m, remaining_m, eta_min, source, updated_at)
    values (p_ride_id, p_lat, p_lng, coalesce(p_heading, 0), greatest(0, coalesce(p_progress_m, 0)), greatest(0, coalesce(p_remaining_m, 0)),
            greatest(0, coalesce(p_eta_min, 0)), p_source, now())
    on conflict (ride_id) do update
      set lat = excluded.lat, lng = excluded.lng, heading = excluded.heading, progress_m = excluded.progress_m,
          remaining_m = excluded.remaining_m, eta_min = excluded.eta_min, source = excluded.source, updated_at = now();

  -- One "almost there" heads-up per passenger once the driver is within 1.5 km of their pickup.
  for r in
    select passenger_id, pickup_name from public.ride_passengers
     where ride_id = p_ride_id and status = 'confirmed'
       and public.haversine_m(p_lat, p_lng, pickup_lat, pickup_lng) <= 1500
       and not exists (
         select 1 from public.notifications n
          where n.user_id = ride_passengers.passenger_id and n.title = 'Driver is almost there' and n.data ->> 'rideId' = p_ride_id::text
       )
  loop
    perform public._notify(r.passenger_id, 'driver_approaching', 'Driver is almost there',
      public._first_name(v_ride.driver_id) || ' is near ' || r.pickup_name || ' on ' || public._route_label(v_ride) || '.',
      jsonb_build_object('rideId', p_ride_id));
  end loop;
end;
$$;

-- -------------------------------------------------------------------- messaging

create or replace function public.send_message(p_ride_id uuid, p_thread_user_id uuid, p_body text) returns public.ride_messages
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_ride public.rides;
  v_body text := public._clean(p_body, 500);
  v_recipient uuid;
  v_msg public.ride_messages;
  v_existing uuid;
  v_title text;
begin
  v_me := public._require_user(true);
  select * into v_ride from public.rides where id = p_ride_id;
  if not found then
    raise exception 'That ride was not found.' using errcode = 'P0002';
  end if;
  if v_body is null or char_length(btrim(p_body)) > 500 then
    raise exception 'Write a message of up to 500 characters.' using errcode = 'P0001';
  end if;
  if p_thread_user_id = v_ride.driver_id then
    raise exception 'Drivers cannot message themselves.' using errcode = '42501';
  end if;
  if v_me.id <> v_ride.driver_id and v_me.id <> p_thread_user_id then
    raise exception 'This conversation is private.' using errcode = '42501';
  end if;

  if v_me.id = v_ride.driver_id then
    -- Drivers only write to people connected with their ride.
    if not exists (select 1 from public.ride_requests where ride_id = p_ride_id and passenger_id = p_thread_user_id)
       and not exists (select 1 from public.ride_passengers where ride_id = p_ride_id and passenger_id = p_thread_user_id)
       and not exists (select 1 from public.ride_messages where ride_id = p_ride_id and thread_user_id = p_thread_user_id) then
      raise exception 'You can only message people who have requested or joined your ride.' using errcode = '42501';
    end if;
  elsif v_ride.status <> 'scheduled'
        and not exists (select 1 from public.ride_requests where ride_id = p_ride_id and passenger_id = v_me.id)
        and not exists (select 1 from public.ride_passengers where ride_id = p_ride_id and passenger_id = v_me.id) then
    raise exception 'This conversation is private.' using errcode = '42501';
  end if;

  insert into public.ride_messages (ride_id, thread_user_id, sender_id, body, read_by)
    values (p_ride_id, p_thread_user_id, v_me.id, v_body, array[v_me.id])
    returning * into v_msg;

  v_recipient := case when v_me.id = v_ride.driver_id then p_thread_user_id else v_ride.driver_id end;
  v_title := 'New message from ' || public._first_name(v_me.id);
  select id into v_existing from public.notifications
   where user_id = v_recipient and type = 'new_message' and read_at is null
     and data ->> 'rideId' = p_ride_id::text and data ->> 'threadUserId' = p_thread_user_id::text
   order by created_at desc limit 1;
  if v_existing is not null then
    update public.notifications set title = v_title, body = left(v_body, 120), created_at = now() where id = v_existing;
  else
    perform public._notify(v_recipient, 'new_message', v_title,
      left(v_body, 120) || case when char_length(v_body) > 120 then '…' else '' end,
      jsonb_build_object('rideId', p_ride_id, 'threadUserId', p_thread_user_id));
  end if;
  return v_msg;
end;
$$;

create or replace function public.mark_thread_read(p_ride_id uuid, p_thread_user_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_ride public.rides;
begin
  v_me := public._require_user(false);
  select * into v_ride from public.rides where id = p_ride_id;
  if not found then
    raise exception 'That ride was not found.' using errcode = 'P0002';
  end if;
  if v_me.id <> v_ride.driver_id and v_me.id <> p_thread_user_id then
    raise exception 'This conversation is private.' using errcode = '42501';
  end if;
  update public.ride_messages set read_by = array_append(read_by, v_me.id)
   where ride_id = p_ride_id and thread_user_id = p_thread_user_id and sender_id <> v_me.id and not (v_me.id = any (read_by));
  update public.notifications set read_at = now()
   where user_id = v_me.id and type = 'new_message' and read_at is null
     and data ->> 'rideId' = p_ride_id::text and data ->> 'threadUserId' = p_thread_user_id::text;
end;
$$;

-- RLS limits these to the caller's own threads (SECURITY INVOKER on purpose).
create or replace function public.my_thread_summaries()
returns table (ride_id uuid, thread_user_id uuid, unread integer, last_message_at timestamptz)
language sql stable security invoker set search_path = public as $$
  select m.ride_id, m.thread_user_id,
         (count(*) filter (where m.sender_id <> auth.uid() and not (auth.uid() = any (m.read_by))))::int,
         max(m.created_at)
    from public.ride_messages m
   group by m.ride_id, m.thread_user_id
   order by max(m.created_at) desc
   limit 100;
$$;

create or replace function public.unread_message_count() returns integer
language sql stable security invoker set search_path = public as $$
  select count(*)::int from public.ride_messages m
   where m.sender_id <> auth.uid() and not (auth.uid() = any (m.read_by));
$$;

-- ----------------------------------------------------------------------- ratings

create or replace function public.submit_rating(
  p_ride_id uuid,
  p_ratee_id uuid,
  p_stars integer,
  p_punctuality integer default null,
  p_communication integer default null,
  p_driving integer default null,
  p_respect integer default null,
  p_review text default null
) returns public.ratings
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_ride public.rides;
  v_row public.ratings;
  v_rode boolean;
  v_ratee_on boolean;
  v_ratee_is_driver boolean;
begin
  v_me := public._require_user(true);
  select * into v_ride from public.rides where id = p_ride_id;
  if not found then
    raise exception 'That ride was not found.' using errcode = 'P0002';
  end if;
  if v_ride.status <> 'completed' then
    raise exception 'You can rate a ride once it is completed.' using errcode = '42501';
  end if;
  if v_me.id = p_ratee_id then
    raise exception 'You cannot rate yourself.' using errcode = '42501';
  end if;
  if p_stars is null or p_stars not between 1 and 5
     or coalesce(p_punctuality, 3) not between 1 and 5 or coalesce(p_communication, 3) not between 1 and 5
     or coalesce(p_driving, 3) not between 1 and 5 or coalesce(p_respect, 3) not between 1 and 5 then
    raise exception 'Ratings are between 1 and 5 stars.' using errcode = 'P0001';
  end if;

  v_rode := v_ride.driver_id = v_me.id
         or exists (select 1 from public.ride_passengers where ride_id = p_ride_id and passenger_id = v_me.id and status = 'dropped_off');
  v_ratee_is_driver := p_ratee_id = v_ride.driver_id;
  v_ratee_on := v_ratee_is_driver
         or exists (select 1 from public.ride_passengers where ride_id = p_ride_id and passenger_id = p_ratee_id and status = 'dropped_off');
  if not v_rode or not v_ratee_on then
    raise exception 'Only people who completed this ride can rate each other.' using errcode = '42501';
  end if;
  if v_me.id <> v_ride.driver_id and not v_ratee_is_driver then
    raise exception 'Passengers rate the driver; drivers rate passengers.' using errcode = '42501';
  end if;
  if exists (select 1 from public.ratings where ride_id = p_ride_id and rater_id = v_me.id and ratee_id = p_ratee_id) then
    raise exception 'You have already rated this ride.' using errcode = 'P0001';
  end if;

  insert into public.ratings (ride_id, rater_id, ratee_id, stars, punctuality, communication, driving, respect, review)
    values (p_ride_id, v_me.id, p_ratee_id, p_stars, p_punctuality, p_communication,
            case when v_ratee_is_driver then p_driving end, p_respect, public._clean(p_review, 280))
    returning * into v_row;
  return v_row;
end;
$$;

-- ------------------------------------------------------------------------ admin

create or replace function public.admin_set_verification(p_user_id uuid, p_status text, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_admin public.profiles;
  v_note text := public._clean(p_reason, 300);
begin
  v_admin := public._require_admin();
  if p_status not in ('pending', 'verified', 'rejected') then
    raise exception 'Invalid verification status.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'That member was not found.' using errcode = 'P0002';
  end if;
  if p_status = 'rejected' and v_note is null then
    raise exception 'Add a short reason so the member knows what to fix.' using errcode = 'P0001';
  end if;

  update public.profiles set verification_status = p_status where id = p_user_id;
  update public.campus_verifications
     set status = p_status, reviewed_by = v_admin.id, reviewed_at = now(),
         review_requested = case when p_status = 'pending' then review_requested else false end,
         rejection_reason = case when p_status = 'rejected' then v_note end
   where user_id = p_user_id;
  perform public._audit(v_admin.id, 'verification.' || p_status, p_user_id, v_note);
  perform public._notify(p_user_id, 'verification_update',
    case p_status when 'verified' then 'Campus account verified' when 'rejected' then 'Verification needs attention' else 'Verification reset' end,
    case p_status
      when 'verified' then 'You can now find rides, offer rides and message drivers.'
      when 'rejected' then btrim('Your verification was not approved. ' || coalesce(v_note, ''))
      else 'Your verification is pending review again.'
    end);
end;
$$;

create or replace function public.admin_set_account_status(p_user_id uuid, p_status text, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_admin public.profiles;
  v_target public.profiles;
  v_note text := public._clean(p_reason, 300);
  r record;
  v_ride public.rides;
begin
  v_admin := public._require_admin();
  if p_status not in ('active', 'suspended') then
    raise exception 'Invalid account status.' using errcode = 'P0001';
  end if;
  select * into v_target from public.profiles where id = p_user_id;
  if not found then
    raise exception 'That member was not found.' using errcode = 'P0002';
  end if;
  if v_target.id = v_admin.id then
    raise exception 'You cannot suspend your own account.' using errcode = 'P0001';
  end if;
  if v_target.role = 'admin' then
    raise exception 'Administrators cannot be suspended from here.' using errcode = 'P0001';
  end if;

  update public.profiles set account_status = p_status where id = p_user_id;
  perform public._audit(v_admin.id, 'account.' || p_status, p_user_id, v_note);
  if p_status <> 'suspended' then return; end if;

  -- A suspended member leaves no loose ends behind.
  for v_ride in select * from public.rides where driver_id = p_user_id and status = 'scheduled' for update loop
    perform public._cancel_ride_record(v_ride, 'The driver’s account is no longer active', false);
  end loop;
  update public.ride_requests set status = 'cancelled', responded_at = now() where passenger_id = p_user_id and status = 'pending';
  for r in
    select rp.id, rp.ride_id, rp.seats, rd.driver_id, rd.departs_at
      from public.ride_passengers rp join public.rides rd on rd.id = rp.ride_id
     where rp.passenger_id = p_user_id and rp.status = 'confirmed' and rd.status = 'scheduled'
  loop
    update public.ride_passengers set status = 'cancelled' where id = r.id;
    update public.rides set seats_taken = public._seats_held(r.ride_id) where id = r.ride_id;
    perform public._notify(r.driver_id, 'ride_cancelled', 'A passenger is no longer available',
      public._first_name(p_user_id) || ' can no longer join your ' || public._fmt_time(r.departs_at) || ' ride.',
      jsonb_build_object('rideId', r.ride_id));
  end loop;
end;
$$;

create or replace function public.admin_resolve_report(p_report_id uuid, p_status text, p_note text default null) returns public.reports
language plpgsql security definer set search_path = public as $$
declare
  v_admin public.profiles;
  v_report public.reports;
  v_note text := public._clean(p_note, 500);
begin
  v_admin := public._require_admin();
  if p_status not in ('reviewing', 'resolved', 'dismissed') then
    raise exception 'Invalid report status.' using errcode = 'P0001';
  end if;
  select * into v_report from public.reports where id = p_report_id for update;
  if not found then
    raise exception 'That report was not found.' using errcode = 'P0002';
  end if;
  if p_status in ('resolved', 'dismissed') and v_note is null then
    raise exception 'Add a resolution note — it is kept in the audit trail.' using errcode = 'P0001';
  end if;

  update public.reports
     set status = p_status,
         resolution_note = coalesce(v_note, resolution_note),
         resolved_by = case when p_status in ('resolved', 'dismissed') then v_admin.id else resolved_by end,
         resolved_at = case when p_status in ('resolved', 'dismissed') then now() else resolved_at end
   where id = p_report_id
   returning * into v_report;
  perform public._audit(v_admin.id, 'report.' || p_status, p_report_id, v_note);
  perform public._notify(v_report.reporter_id, 'report_update',
    case when p_status = 'reviewing' then 'We are looking into your report' else 'Your report was reviewed' end,
    case when p_status = 'reviewing' then 'A campus administrator has picked up your report.'
         else 'Thank you for helping keep SmartRide safe. A resolution note has been recorded.' end,
    jsonb_build_object('reportId', p_report_id));
  return v_report;
end;
$$;

-- Compact facts for the admin dashboard; the client folds them into charts (src/lib/analytics.ts).
-- Contains no names, emails or messages, and ride rows carry only coarse origin coordinates.
create or replace function public.admin_analytics_facts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return jsonb_build_object(
    'profiles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'createdAt', created_at, 'verificationStatus', verification_status, 'accountStatus', account_status,
        'ratingAvg', rating_avg, 'ratingCount', rating_count))
      from (select * from public.profiles order by created_at desc limit 20000) p
    ), '[]'::jsonb),
    'rides', coalesce((
      select jsonb_agg(jsonb_build_object(
        'status', r.status, 'departAt', r.departs_at, 'originName', r.origin_name, 'destinationName', r.destination_name,
        'originLat', r.origin_lat, 'originLng', r.origin_lng, 'distanceKm', r.distance_km, 'vehicleType', r.vehicle_type,
        'seatsShared', coalesce(s.seats, 0)))
      from (select * from public.rides where departs_at > now() - interval '400 days' order by departs_at desc limit 20000) r
      left join lateral (
        select sum(seats)::int as seats from public.ride_passengers
         where ride_id = r.id and status in ('confirmed', 'boarded', 'dropped_off')
      ) s on true
    ), '[]'::jsonb),
    'openReports', (select count(*) from public.reports where status in ('open', 'reviewing')),
    'pendingVerifications', (select count(*) from public.campus_verifications where status = 'pending' and review_requested)
  );
end;
$$;

-- --------------------------------------------------------------- public + cron

-- Aggregated, anonymous corridor statistics — safe for the signed-out routes page.
create or replace function public.popular_routes()
returns table (
  origin_name text, destination_name text, via text[], rides_count integer, upcoming_rides integer,
  distance_km numeric, typical_minutes integer, next_departure_at timestamptz
)
language sql stable security definer set search_path = public as $$
  with grouped as (
    select r.origin_name, r.destination_name,
           count(*)::int as rides_count,
           (count(*) filter (where r.status = 'scheduled' and r.departs_at > now()))::int as upcoming_rides,
           round(avg(r.distance_km), 1) as distance_km,
           round(avg(r.duration_min))::int as typical_minutes,
           min(r.departs_at) filter (where r.status = 'scheduled' and r.departs_at > now()) as next_departure_at,
           (array_agg(r.id order by r.departs_at desc))[1] as sample_id
      from public.rides r
     where r.status <> 'cancelled'
     group by r.origin_name, r.destination_name
  )
  select g.origin_name, g.destination_name,
         coalesce((select array_agg(s.name order by s.position) from public.ride_stops s where s.ride_id = g.sample_id and s.kind = 'stop'), '{}'::text[]),
         g.rides_count, g.upcoming_rides, g.distance_km, g.typical_minutes, g.next_departure_at
    from grouped g
   order by g.rides_count desc, g.origin_name;
$$;

-- Reminders for rides leaving within 30 minutes, and cleanup of requests nobody answered in time.
-- Schedule with pg_cron (Supabase: Database → Extensions → pg_cron), or call from a scheduled Edge Function:
--   select cron.schedule('smartride-maintenance', '*/5 * * * *', $$select public.run_maintenance()$$);
create or replace function public.run_maintenance() returns integer
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_sent integer := 0;
begin
  for r in
    select u.user_id, rd.id as ride_id, rd.origin_name, rd.destination_name, rd.departs_at
      from public.rides rd
      cross join lateral (
        select rd.driver_id as user_id
        union
        select passenger_id from public.ride_passengers where ride_id = rd.id and status = 'confirmed'
      ) u
     where rd.status = 'scheduled' and rd.departs_at between now() and now() + interval '30 minutes'
       and not exists (
         select 1 from public.notifications n
          where n.user_id = u.user_id and n.type = 'ride_starting_soon' and n.data ->> 'rideId' = rd.id::text
       )
  loop
    perform public._notify(r.user_id, 'ride_starting_soon', 'Ride starting soon',
      r.origin_name || ' → ' || r.destination_name || ' departs at ' || public._fmt_time(r.departs_at) || '.',
      jsonb_build_object('rideId', r.ride_id));
    v_sent := v_sent + 1;
  end loop;

  update public.ride_requests rq set status = 'expired', responded_at = now()
    from public.rides rd
   where rd.id = rq.ride_id and rq.status = 'pending' and rd.status = 'scheduled' and rd.departs_at < now();
  return v_sent;
end;
$$;

-- ------------------------------------------------------------------------ grants
-- Nothing is callable by default. Internal helpers (leading underscore, run_maintenance) are reachable
-- only from other SECURITY DEFINER functions or the service role.

revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function
  public.is_admin(), public.is_active_member(), public.is_verified(),
  public.is_ride_driver(uuid), public.is_ride_participant(uuid), public.has_ride_request(uuid),
  public.haversine_m(double precision, double precision, double precision, double precision),
  public.create_ride(jsonb, jsonb, timestamptz[]),
  public.request_ride(uuid, integer, jsonb, text, integer, integer, text, integer),
  public.respond_to_request(uuid, text),
  public.cancel_request(uuid),
  public.leave_ride(uuid),
  public.cancel_ride(uuid, text, text),
  public.advance_ride(uuid, text),
  public.publish_live_location(uuid, double precision, double precision, double precision, integer, integer, integer, text),
  public.send_message(uuid, uuid, text),
  public.mark_thread_read(uuid, uuid),
  public.my_thread_summaries(),
  public.unread_message_count(),
  public.submit_rating(uuid, uuid, integer, integer, integer, integer, integer, text),
  public.submit_manual_review(text, text),
  public.demo_verify_me(),
  public.admin_set_verification(uuid, text, text),
  public.admin_set_account_status(uuid, text, text),
  public.admin_resolve_report(uuid, text, text),
  public.admin_analytics_facts()
to authenticated;

grant execute on function public.popular_routes() to anon, authenticated;

-- #############################################################################
-- 20260201000000_applications.sql
-- #############################################################################

-- =============================================================================
-- Verification applications
--
-- Turns the ID-review flow into a trackable application:
--   * a public Application ID (SR-XXXXXXXX) and a status lookup that needs no account
--   * a private document bucket (admins view documents through short-lived signed URLs)
--   * review stages: submitted -> under review -> action required -> approved
--   * standardised rejection reasons, bulk review and tags for administrators
--   * audit entries with the caller's IP address, and SLA statistics
--   * database-enforced rate limits and an outbox for e-mail / SMS notifications
--
-- Additive only: existing rows, columns and functions keep working.
-- =============================================================================

-- ------------------------------------------------------------------ application columns

alter table public.campus_verifications
  add column application_ref text,
  add column submitted_at timestamptz,
  add column review_started_at timestamptz,
  add column applicant_name text check (char_length(applicant_name) <= 80),
  add column applicant_dob date,
  add column document_path text check (char_length(document_path) <= 200),
  add column document_uploaded_at timestamptz,
  add column ocr_used boolean not null default false,
  add column rejection_code text check (rejection_code in ('document_unreadable', 'expired_id', 'name_mismatch', 'ineligible_applicant', 'other')),
  add column tags text[] not null default '{}' check (cardinality(tags) <= 5);

create unique index campus_verifications_ref_key on public.campus_verifications (application_ref) where application_ref is not null;
create index campus_verifications_queue_idx on public.campus_verifications (review_requested, status, submitted_at desc);

alter table public.app_settings add column site_url text not null default 'https://smartride-beta.vercel.app'
  check (site_url ~ '^https?://[^\s]+$');

-- Who did it, from where, and to which application.
alter table public.audit_log
  add column ip_address text,
  add column target_application_id uuid references public.campus_verifications (id) on delete set null;
create index audit_log_target_idx on public.audit_log (target_id, created_at desc);

-- ------------------------------------------------------------------ rate limiting + outbox

create table public.rate_limit_events (
  id bigint generated always as identity primary key,
  bucket text not null,
  subject text not null,
  created_at timestamptz not null default now()
);
create index rate_limit_events_lookup on public.rate_limit_events (bucket, subject, created_at desc);
alter table public.rate_limit_events enable row level security;
revoke all on public.rate_limit_events from anon, authenticated;

-- E-mail / SMS notifications waiting to be sent. A worker (supabase/functions/send-notifications) delivers them
-- with Resend / Twilio when those are configured; until then rows simply wait or are marked skipped.
create table public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete cascade,
  channel text not null check (channel in ('email', 'sms')),
  template text not null check (char_length(template) <= 60),
  to_address text not null check (char_length(to_address) <= 254),
  subject text check (char_length(subject) <= 200),
  body text not null check (char_length(body) <= 1500),
  link text check (char_length(link) <= 500),
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index notification_outbox_queue_idx on public.notification_outbox (status, created_at);
alter table public.notification_outbox enable row level security;
revoke all on public.notification_outbox from anon, authenticated;

-- ------------------------------------------------------------------ helpers

-- Best-effort caller IP. cf-connecting-ip is set by the edge proxy and cannot be forged by the client;
-- x-forwarded-for is the fallback.
create or replace function public._request_ip() returns text
language plpgsql stable as $$
declare
  v_headers json;
  v_ip text;
begin
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    return null;
  end;
  if v_headers is null then return null; end if;
  v_ip := coalesce(v_headers ->> 'cf-connecting-ip', split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1), v_headers ->> 'x-real-ip');
  return left(nullif(btrim(v_ip), ''), 64);
end;
$$;

-- Sliding-window limiter. Raises when the caller has used up `p_max` events in the window; otherwise records one.
-- NOTE: a raised exception rolls the whole call back, so callers that must count *failed* attempts
-- (see track_application) return normally instead of raising after the limiter has run.
create or replace function public._rate_limit(p_bucket text, p_subject text, p_max integer, p_window interval) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_subject text := coalesce(nullif(btrim(p_subject), ''), 'unknown');
begin
  if (select count(*) from public.rate_limit_events
       where bucket = p_bucket and subject = v_subject and created_at > now() - p_window) >= p_max then
    raise exception 'You are doing that too quickly. Please wait a moment and try again.' using errcode = '53400';
  end if;
  insert into public.rate_limit_events (bucket, subject) values (p_bucket, v_subject);
end;
$$;

create or replace function public._audit_app(p_actor uuid, p_action text, p_user uuid, p_application uuid, p_detail text)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_id, action, target_id, target_application_id, detail, ip_address)
  values (p_actor, p_action, p_user, p_application, p_detail, public._request_ip());
$$;

-- Existing audit calls now record the caller's IP too.
create or replace function public._audit(p_actor uuid, p_action text, p_target uuid, p_detail text)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_id, action, target_id, detail, ip_address) values (p_actor, p_action, p_target, p_detail, public._request_ip());
$$;

create or replace function public._new_application_ref() returns text
language plpgsql security definer set search_path = public as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; -- no 0/O/1/I/L
  v_ref text;
begin
  loop
    v_ref := 'SR-';
    for i in 1..8 loop
      v_ref := v_ref || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.campus_verifications where application_ref = v_ref);
  end loop;
  return v_ref;
end;
$$;

create or replace function public._stage(p_row public.campus_verifications) returns text
language sql immutable as $$
  select case
    when p_row.status = 'verified' then 'approved'
    when p_row.status = 'rejected' then 'action_required'
    when p_row.review_requested and p_row.review_started_at is not null then 'under_review'
    when p_row.review_requested then 'submitted'
    else null
  end;
$$;

-- The administrators' queue: one row per application with the member's name, e-mail and role.
-- security_invoker means the caller's own row-level security applies: administrators see every application,
-- a member would only ever see their own.
create view public.application_queue with (security_invoker = true) as
  select cv.user_id, cv.application_ref, cv.status, cv.review_requested, cv.review_started_at, cv.submitted_at, cv.reviewed_at,
         cv.email_domain, cv.student_id_ref, cv.applicant_name, cv.rejection_code, cv.tags,
         (cv.document_path is not null) as has_document, cv.ocr_used,
         p.full_name, p.email, p.role, p.account_status
    from public.campus_verifications cv
    join public.profiles p on p.id = cv.user_id
   where cv.application_ref is not null;
revoke all on public.application_queue from anon, authenticated;
grant select on public.application_queue to authenticated;

create or replace function public._rejection_label(p_code text) returns text
language sql immutable as $$
  select case p_code
    when 'document_unreadable' then 'Your document is unreadable or blurry — please upload a clear photo of your ID.'
    when 'expired_id' then 'Your ID has expired — please upload a current student or staff ID.'
    when 'name_mismatch' then 'The name on your ID does not match your account — please upload the right document.'
    when 'ineligible_applicant' then 'This ID is not eligible for the campus community.'
    else ''
  end;
$$;

-- Queue an e-mail (and an SMS when the member gave a phone number) for the outbox worker.
create or replace function public._queue_external(p_user uuid, p_template text, p_subject text, p_body text, p_link text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_phone text;
begin
  select email, phone into v_email, v_phone from public.profiles where id = p_user;
  if v_email is not null then
    insert into public.notification_outbox (user_id, channel, template, to_address, subject, body, link)
    values (p_user, 'email', p_template, v_email, left(p_subject, 200), left(p_body, 1500), left(p_link, 500));
  end if;
  if v_phone is not null then
    insert into public.notification_outbox (user_id, channel, template, to_address, subject, body, link)
    values (p_user, 'sms', p_template, v_phone, null, left(p_subject || ' ' || coalesce(p_link, ''), 300), left(p_link, 500));
  end if;
end;
$$;

-- The document must live in the caller's own folder of the private bucket (and exist, where Storage is available).
create or replace function public._check_document_path(p_user uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_exists boolean := true;
begin
  if p_path is null or p_path !~ ('^' || p_user::text || '/[A-Za-z0-9._-]{1,120}$') then
    raise exception 'Upload a clear photo of your ID to continue.' using errcode = 'P0001';
  end if;
  if to_regclass('storage.objects') is not null then
    execute 'select exists (select 1 from storage.objects where bucket_id = ''id-documents'' and name = $1)' into v_exists using p_path;
    if not v_exists then
      raise exception 'We could not find that upload. Please try uploading your ID again.' using errcode = 'P0001';
    end if;
  end if;
end;
$$;

-- ------------------------------------------------------------------ member: apply / re-upload / track

create or replace function public.submit_verification_application(
  p_student_id_ref text,
  p_note text,
  p_applicant_name text,
  p_applicant_dob date,
  p_document_path text,
  p_ocr_used boolean default false
) returns public.campus_verifications
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_ref text := public._clean_line(p_student_id_ref, 30);
  v_name text := public._clean_line(p_applicant_name, 80);
  v_row public.campus_verifications;
  v_site text;
begin
  v_me := public._require_user(false);
  if v_me.verification_status = 'verified' then
    raise exception 'Your account is already verified.' using errcode = 'P0001';
  end if;
  if v_ref is null or char_length(v_ref) < 4 or v_ref !~ '^[A-Za-z0-9/_-]+$' then
    raise exception 'Enter your roll number or employee ID (letters, numbers, / _ - only).' using errcode = 'P0001';
  end if;
  if v_name is null or char_length(v_name) < 2 then
    raise exception 'Enter your full name as it appears on your ID.' using errcode = 'P0001';
  end if;
  if p_applicant_dob is not null and (p_applicant_dob > current_date or p_applicant_dob < date '1920-01-01') then
    raise exception 'That date of birth does not look right.' using errcode = 'P0001';
  end if;
  perform public._check_document_path(v_me.id, p_document_path);

  -- Five applications per member and twenty per network per hour (a campus shares one public address).
  perform public._rate_limit('apply-user', v_me.id::text, 5, interval '1 hour');
  perform public._rate_limit('apply-ip', public._request_ip(), 20, interval '1 hour');

  update public.campus_verifications
     set method = 'manual_review', status = 'pending', review_requested = true,
         student_id_ref = v_ref, note = public._clean(p_note, 300),
         applicant_name = v_name, applicant_dob = p_applicant_dob,
         document_path = p_document_path, document_uploaded_at = now(), ocr_used = coalesce(p_ocr_used, false),
         rejection_reason = null, rejection_code = null, review_started_at = null,
         submitted_at = now(), application_ref = coalesce(application_ref, public._new_application_ref())
   where user_id = v_me.id
   returning * into v_row;
  update public.profiles set verification_status = 'pending' where id = v_me.id;

  select site_url into v_site from public.app_settings;
  perform public._audit_app(v_me.id, 'verification.submitted', v_me.id, v_row.id, v_row.application_ref);
  perform public._notify(v_me.id, 'verification_update', 'Application submitted',
    'Your application ' || v_row.application_ref || ' is with an administrator. You can follow it any time from the Track page.',
    jsonb_build_object('applicationRef', v_row.application_ref));
  perform public._queue_external(v_me.id, 'application_submitted',
    'We received your SmartRide application ' || v_row.application_ref,
    'Thanks! Your campus verification application ' || v_row.application_ref || ' was submitted. Track its progress with this Application ID and the email or phone number you applied with.',
    v_site || '/track?ref=' || v_row.application_ref);
  return v_row;
end;
$$;

-- "Action required" -> the member replaces only the document; nothing else has to be re-entered.
create or replace function public.reupload_verification_document(p_document_path text) returns public.campus_verifications
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_row public.campus_verifications;
  v_site text;
begin
  v_me := public._require_user(false);
  select * into v_row from public.campus_verifications where user_id = v_me.id for update;
  if not found or v_row.application_ref is null or v_row.status <> 'rejected' then
    raise exception 'There is no application waiting for a new document.' using errcode = 'P0001';
  end if;
  perform public._check_document_path(v_me.id, p_document_path);
  perform public._rate_limit('apply-user', v_me.id::text, 5, interval '1 hour');
  perform public._rate_limit('apply-ip', public._request_ip(), 20, interval '1 hour');

  update public.campus_verifications
     set document_path = p_document_path, document_uploaded_at = now(), status = 'pending', review_requested = true,
         rejection_reason = null, rejection_code = null, review_started_at = null, submitted_at = now()
   where user_id = v_me.id
   returning * into v_row;
  update public.profiles set verification_status = 'pending' where id = v_me.id;

  select site_url into v_site from public.app_settings;
  perform public._audit_app(v_me.id, 'verification.reuploaded', v_me.id, v_row.id, v_row.application_ref);
  perform public._notify(v_me.id, 'verification_update', 'New document received',
    'Thanks — application ' || v_row.application_ref || ' is back with an administrator.',
    jsonb_build_object('applicationRef', v_row.application_ref));
  perform public._queue_external(v_me.id, 'application_resubmitted',
    'We received your new document for ' || v_row.application_ref,
    'Thanks! Your new document for application ' || v_row.application_ref || ' is with an administrator.',
    v_site || '/track?ref=' || v_row.application_ref);
  return v_row;
end;
$$;

-- Public status lookup: Application ID + the e-mail or phone the member signed up with.
-- Returns null (not an error) when nothing matches, so failed guesses still count against the rate limit.
create or replace function public.track_application(p_ref text, p_contact text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_ref text := upper(btrim(coalesce(p_ref, '')));
  v_contact text := lower(btrim(coalesce(p_contact, '')));
  v_digits text := regexp_replace(v_contact, '\D', '', 'g');
  v_row public.campus_verifications;
  v_profile public.profiles;
begin
  if v_ref !~ '^SR-[A-Z0-9]{8}$' or char_length(v_contact) < 5 or char_length(v_contact) > 254 then
    raise exception 'Enter your Application ID (like SR-ABCD2345) and the email or phone number you applied with.' using errcode = 'P0001';
  end if;
  perform public._rate_limit('track-ip', public._request_ip(), 20, interval '1 hour');
  perform public._rate_limit('track-ref', v_ref, 10, interval '1 hour');

  select * into v_row from public.campus_verifications where application_ref = v_ref;
  if not found then return null; end if;
  select * into v_profile from public.profiles where id = v_row.user_id;
  if not (
    lower(v_profile.email) = v_contact
    or (char_length(v_digits) >= 10 and right(regexp_replace(coalesce(v_profile.phone, ''), '\D', '', 'g'), 10) = right(v_digits, 10))
  ) then
    return null;
  end if;

  return jsonb_build_object(
    'applicationRef', v_row.application_ref,
    'stage', public._stage(v_row),
    'submittedAt', v_row.submitted_at,
    'updatedAt', v_row.updated_at,
    'reviewStartedAt', v_row.review_started_at,
    'reviewedAt', v_row.reviewed_at,
    'rejectionCode', v_row.rejection_code,
    'rejectionReason', v_row.rejection_reason,
    'canReupload', v_row.status = 'rejected'
  );
end;
$$;

-- Same behaviour as before, plus an Application ID, submission time and the hourly limit.
create or replace function public.submit_manual_review(p_student_id_ref text, p_note text default null)
returns public.campus_verifications
language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  v_ref text := public._clean_line(p_student_id_ref, 30);
  v_row public.campus_verifications;
begin
  v_me := public._require_user(false);
  if v_me.verification_status = 'verified' then
    raise exception 'Your account is already verified.' using errcode = 'P0001';
  end if;
  if v_ref is null or char_length(v_ref) < 4 or v_ref !~ '^[A-Za-z0-9/_-]+$' then
    raise exception 'Enter your roll number or employee ID (letters, numbers, / _ - only).' using errcode = 'P0001';
  end if;
  perform public._rate_limit('apply-user', v_me.id::text, 5, interval '1 hour');

  update public.campus_verifications
     set method = 'manual_review', status = 'pending', review_requested = true,
         student_id_ref = v_ref, note = public._clean(p_note, 300), rejection_reason = null, rejection_code = null,
         review_started_at = null, submitted_at = now(), application_ref = coalesce(application_ref, public._new_application_ref())
   where user_id = v_me.id
   returning * into v_row;
  update public.profiles set verification_status = 'pending' where id = v_me.id;
  return v_row;
end;
$$;

-- ------------------------------------------------------------------ administrators

create or replace function public.admin_start_review(p_user_id uuid) returns public.campus_verifications
language plpgsql security definer set search_path = public as $$
declare
  v_admin public.profiles;
  v_row public.campus_verifications;
  v_site text;
begin
  v_admin := public._require_admin();
  select * into v_row from public.campus_verifications where user_id = p_user_id for update;
  if not found then
    raise exception 'That application was not found.' using errcode = 'P0002';
  end if;
  -- Idempotent: opening an application that is already under review (or decided) changes nothing.
  if v_row.status <> 'pending' or not v_row.review_requested or v_row.review_started_at is not null then
    return v_row;
  end if;

  update public.campus_verifications set review_started_at = now(), reviewed_by = v_admin.id
   where user_id = p_user_id returning * into v_row;
  select site_url into v_site from public.app_settings;
  perform public._audit_app(v_admin.id, 'verification.review_started', p_user_id, v_row.id, v_row.application_ref);
  perform public._notify(p_user_id, 'verification_update', 'Your application is under review',
    'An administrator has started reviewing ' || coalesce(v_row.application_ref, 'your application') || '.',
    jsonb_build_object('applicationRef', v_row.application_ref));
  if v_row.application_ref is not null then
    perform public._queue_external(p_user_id, 'application_under_review',
      'Your SmartRide application ' || v_row.application_ref || ' is under review',
      'An administrator has started reviewing your application ' || v_row.application_ref || '. We will let you know the outcome.',
      v_site || '/track?ref=' || v_row.application_ref);
  end if;
  return v_row;
end;
$$;

-- One decision, shared by the single and bulk entry points. p_decision: approve | reject | reset.
create or replace function public._review_application(p_admin public.profiles, p_user_id uuid, p_decision text, p_reason_code text, p_note text)
returns public.campus_verifications
language plpgsql security definer set search_path = public as $$
declare
  v_row public.campus_verifications;
  v_note text := public._clean(p_note, 300);
  v_reason text;
  v_site text;
  v_ref text;
begin
  if p_decision not in ('approve', 'reject', 'reset') then
    raise exception 'Invalid decision.' using errcode = 'P0001';
  end if;
  select * into v_row from public.campus_verifications where user_id = p_user_id for update;
  if not found then
    raise exception 'That application was not found.' using errcode = 'P0002';
  end if;
  select site_url into v_site from public.app_settings;
  v_ref := coalesce(v_row.application_ref, 'your application');

  if p_decision = 'approve' then
    update public.profiles set verification_status = 'verified' where id = p_user_id;
    update public.campus_verifications
       set status = 'verified', reviewed_by = p_admin.id, reviewed_at = now(), review_requested = false,
           rejection_reason = null, rejection_code = null
     where user_id = p_user_id returning * into v_row;
    perform public._audit_app(p_admin.id, 'verification.approved', p_user_id, v_row.id, v_note);
    perform public._notify(p_user_id, 'verification_update', 'Campus account verified',
      'You can now find rides, offer rides and message drivers.', jsonb_build_object('applicationRef', v_row.application_ref));
    if v_row.application_ref is not null then
      perform public._queue_external(p_user_id, 'application_approved',
        'Your SmartRide account is verified (' || v_row.application_ref || ')',
        'Good news — your campus verification was approved. You can now find rides, offer rides and message drivers.',
        v_site || '/dashboard');
    end if;

  elsif p_decision = 'reject' then
    if p_reason_code is null or p_reason_code not in ('document_unreadable', 'expired_id', 'name_mismatch', 'ineligible_applicant', 'other') then
      raise exception 'Choose a reason so the member knows what to fix.' using errcode = 'P0001';
    end if;
    if p_reason_code = 'other' and v_note is null then
      raise exception 'Add a short reason so the member knows what to fix.' using errcode = 'P0001';
    end if;
    v_reason := left(btrim(public._rejection_label(p_reason_code) || ' ' || coalesce(v_note, '')), 300);
    update public.profiles set verification_status = 'rejected' where id = p_user_id;
    update public.campus_verifications
       set status = 'rejected', reviewed_by = p_admin.id, reviewed_at = now(), review_requested = false,
           rejection_reason = v_reason, rejection_code = p_reason_code
     where user_id = p_user_id returning * into v_row;
    perform public._audit_app(p_admin.id, 'verification.rejected', p_user_id, v_row.id, p_reason_code || coalesce(': ' || v_note, ''));
    perform public._notify(p_user_id, 'verification_update', 'Action required on your application',
      v_reason || ' You can upload a new document without re-entering your details.',
      jsonb_build_object('applicationRef', v_row.application_ref, 'reasonCode', p_reason_code, 'reupload', true));
    perform public._queue_external(p_user_id, 'application_action_required',
      'Action required on your SmartRide application',
      v_reason || ' Upload a new document using the secure link below — you do not need to fill in the form again.',
      v_site || '/verify?reupload=1');

  else
    update public.profiles set verification_status = 'pending' where id = p_user_id;
    update public.campus_verifications
       set status = 'pending', reviewed_by = p_admin.id, reviewed_at = now(), review_started_at = null,
           rejection_reason = null, rejection_code = null
     where user_id = p_user_id returning * into v_row;
    perform public._audit_app(p_admin.id, 'verification.reset', p_user_id, v_row.id, v_note);
    perform public._notify(p_user_id, 'verification_update', 'Verification reset', 'Your verification is pending review again.');
  end if;

  return v_row;
end;
$$;

create or replace function public.admin_review_application(p_user_id uuid, p_decision text, p_reason_code text default null, p_note text default null)
returns public.campus_verifications
language plpgsql security definer set search_path = public as $$
begin
  return public._review_application(public._require_admin(), p_user_id, p_decision, p_reason_code, p_note);
end;
$$;

-- Up to 100 applications at once. Each one is decided on its own, so one bad row never blocks the rest.
create or replace function public.admin_bulk_review(p_user_ids uuid[], p_decision text, p_reason_code text default null, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_admin public.profiles;
  v_id uuid;
  v_done integer := 0;
  v_failed jsonb := '[]'::jsonb;
begin
  v_admin := public._require_admin();
  if p_user_ids is null or cardinality(p_user_ids) = 0 then
    raise exception 'Select at least one application.' using errcode = 'P0001';
  end if;
  if cardinality(p_user_ids) > 100 then
    raise exception 'Select up to 100 applications at a time.' using errcode = 'P0001';
  end if;
  if p_decision not in ('approve', 'reject') then
    raise exception 'Invalid decision.' using errcode = 'P0001';
  end if;
  -- Validate the reason once, up front, so a rejection never half-applies.
  if p_decision = 'reject' and (p_reason_code is null or p_reason_code not in ('document_unreadable', 'expired_id', 'name_mismatch', 'ineligible_applicant', 'other')) then
    raise exception 'Choose a reason so the members know what to fix.' using errcode = 'P0001';
  end if;
  if p_decision = 'reject' and p_reason_code = 'other' and public._clean(p_note, 300) is null then
    raise exception 'Add a short reason so the members know what to fix.' using errcode = 'P0001';
  end if;

  for v_id in select distinct unnest(p_user_ids) loop
    begin
      perform public._review_application(v_admin, v_id, p_decision, p_reason_code, p_note);
      v_done := v_done + 1;
    exception when others then
      v_failed := v_failed || jsonb_build_object('userId', v_id, 'message', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('processed', v_done, 'failed', v_failed);
end;
$$;

create or replace function public.admin_tag_applications(p_user_ids uuid[], p_tag text, p_remove boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_admin public.profiles;
  v_tag text := lower(btrim(coalesce(p_tag, '')));
  v_row public.campus_verifications;
  v_id uuid;
  v_done integer := 0;
begin
  v_admin := public._require_admin();
  if v_tag !~ '^[a-z0-9][a-z0-9 _-]{1,23}$' then
    raise exception 'Tags are 2-24 characters: letters, numbers, spaces, - and _.' using errcode = 'P0001';
  end if;
  if p_user_ids is null or cardinality(p_user_ids) = 0 or cardinality(p_user_ids) > 100 then
    raise exception 'Select between 1 and 100 applications.' using errcode = 'P0001';
  end if;
  for v_id in select distinct unnest(p_user_ids) loop
    select * into v_row from public.campus_verifications where user_id = v_id for update;
    if not found then continue; end if;
    if p_remove then
      update public.campus_verifications set tags = array_remove(tags, v_tag) where user_id = v_id;
    elsif not (v_tag = any (v_row.tags)) then
      if cardinality(v_row.tags) >= 5 then continue; end if;
      update public.campus_verifications set tags = array_append(tags, v_tag) where user_id = v_id;
    else
      continue;
    end if;
    perform public._audit_app(v_admin.id, case when p_remove then 'verification.untagged' else 'verification.tagged' end, v_id, v_row.id, v_tag);
    v_done := v_done + 1;
  end loop;
  return v_done;
end;
$$;

-- Queue size, approval rate, processing time (submission -> approval) and a 30-day volume trend.
create or replace function public.admin_application_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_total integer;
  v_pending integer;
  v_under integer;
  v_approved integer;
  v_rejected integer;
  v_avg numeric;
  v_trend jsonb;
begin
  perform public._require_admin();
  select count(*) filter (where application_ref is not null),
         count(*) filter (where application_ref is not null and status = 'pending' and review_requested),
         count(*) filter (where application_ref is not null and status = 'pending' and review_requested and review_started_at is not null),
         count(*) filter (where application_ref is not null and status = 'verified'),
         count(*) filter (where application_ref is not null and status = 'rejected')
    into v_total, v_pending, v_under, v_approved, v_rejected
    from public.campus_verifications;

  select round(avg(extract(epoch from (reviewed_at - submitted_at)) / 3600.0)::numeric, 1) into v_avg
    from public.campus_verifications
   where application_ref is not null and status = 'verified' and submitted_at is not null and reviewed_at >= submitted_at;

  select coalesce(jsonb_agg(jsonb_build_object('date', to_char(day, 'YYYY-MM-DD'), 'submitted', coalesce(s.n, 0), 'approved', coalesce(a.n, 0)) order by day), '[]'::jsonb)
    into v_trend
    from generate_series((current_date - 29)::timestamp, current_date::timestamp, interval '1 day') as day
    left join (select date_trunc('day', created_at) as d, count(*) as n from public.audit_log
                where action in ('verification.submitted', 'verification.reuploaded') and created_at >= current_date - 29 group by 1) s on s.d = day
    left join (select date_trunc('day', created_at) as d, count(*) as n from public.audit_log
                where action = 'verification.approved' and created_at >= current_date - 29 group by 1) a on a.d = day;

  return jsonb_build_object(
    'total', v_total,
    'pending', v_pending,
    'underReview', v_under,
    'approved', v_approved,
    'rejected', v_rejected,
    'approvalRate', case when v_approved + v_rejected = 0 then null else round(100.0 * v_approved / (v_approved + v_rejected), 1) end,
    'avgProcessingHours', v_avg,
    'trend', v_trend
  );
end;
$$;

-- Housekeeping: same ride reminders as before, plus old rate-limit rows and delivered notifications.
create or replace function public.run_maintenance() returns integer
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_sent integer := 0;
begin
  for r in
    select u.user_id, rd.id as ride_id, rd.origin_name, rd.destination_name, rd.departs_at
      from public.rides rd
      cross join lateral (
        select rd.driver_id as user_id
        union
        select passenger_id from public.ride_passengers where ride_id = rd.id and status = 'confirmed'
      ) u
     where rd.status = 'scheduled' and rd.departs_at between now() and now() + interval '30 minutes'
       and not exists (
         select 1 from public.notifications n
          where n.user_id = u.user_id and n.type = 'ride_starting_soon' and n.data ->> 'rideId' = rd.id::text
       )
  loop
    perform public._notify(r.user_id, 'ride_starting_soon', 'Ride starting soon',
      r.origin_name || ' → ' || r.destination_name || ' departs at ' || public._fmt_time(r.departs_at) || '.',
      jsonb_build_object('rideId', r.ride_id));
    v_sent := v_sent + 1;
  end loop;

  update public.ride_requests rq set status = 'expired', responded_at = now()
    from public.rides rd
   where rd.id = rq.ride_id and rq.status = 'pending' and rd.status = 'scheduled' and rd.departs_at < now();

  delete from public.rate_limit_events where created_at < now() - interval '1 day';
  delete from public.notification_outbox
   where (status in ('sent', 'skipped') and created_at < now() - interval '30 days')
      or (status in ('queued', 'failed') and created_at < now() - interval '14 days');
  return v_sent;
end;
$$;

-- ------------------------------------------------------------------ backfill

-- Applications that were submitted before this migration get an Application ID so they can be tracked too.
do $$
declare
  r record;
begin
  for r in select id from public.campus_verifications where application_ref is null and (review_requested or method = 'manual_review') loop
    update public.campus_verifications set application_ref = public._new_application_ref(), submitted_at = coalesce(submitted_at, created_at) where id = r.id;
  end loop;
end $$;

-- ------------------------------------------------------------------ private document storage

do $$
begin
  if to_regclass('storage.buckets') is not null then
    -- Private: nothing is publicly readable. Administrators see documents through short-lived signed URLs.
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('id-documents', 'id-documents', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;

    execute $p$create policy id_documents_insert_own on storage.objects for insert to authenticated
      with check (bucket_id = 'id-documents' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy id_documents_select_own_or_admin on storage.objects for select to authenticated
      using (bucket_id = 'id-documents' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()))$p$;
    execute $p$create policy id_documents_delete_own on storage.objects for delete to authenticated
      using (bucket_id = 'id-documents' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
  end if;
end $$;

-- ------------------------------------------------------------------ grants
-- Re-state the whole list: new functions are executable by PUBLIC when created, so everything is revoked
-- and granted back explicitly. Helpers (leading underscore) stay unreachable from the API.

revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function
  public.is_admin(), public.is_active_member(), public.is_verified(),
  public.is_ride_driver(uuid), public.is_ride_participant(uuid), public.has_ride_request(uuid),
  public.haversine_m(double precision, double precision, double precision, double precision),
  public.create_ride(jsonb, jsonb, timestamptz[]),
  public.request_ride(uuid, integer, jsonb, text, integer, integer, text, integer),
  public.respond_to_request(uuid, text),
  public.cancel_request(uuid),
  public.leave_ride(uuid),
  public.cancel_ride(uuid, text, text),
  public.advance_ride(uuid, text),
  public.publish_live_location(uuid, double precision, double precision, double precision, integer, integer, integer, text),
  public.send_message(uuid, uuid, text),
  public.mark_thread_read(uuid, uuid),
  public.my_thread_summaries(),
  public.unread_message_count(),
  public.submit_rating(uuid, uuid, integer, integer, integer, integer, integer, text),
  public.submit_manual_review(text, text),
  public.submit_verification_application(text, text, text, date, text, boolean),
  public.reupload_verification_document(text),
  public.demo_verify_me(),
  public.admin_set_verification(uuid, text, text),
  public.admin_set_account_status(uuid, text, text),
  public.admin_resolve_report(uuid, text, text),
  public.admin_analytics_facts(),
  public.admin_start_review(uuid),
  public.admin_review_application(uuid, text, text, text),
  public.admin_bulk_review(uuid[], text, text, text),
  public.admin_tag_applications(uuid[], text, boolean),
  public.admin_application_stats()
to authenticated;

-- Signed-out visitors may read corridor statistics and look up an application with its ID + contact.
grant execute on function public.popular_routes() to anon, authenticated;
grant execute on function public.track_application(text, text) to anon, authenticated;

-- #############################################################################
-- seed.sql
-- #############################################################################

-- =============================================================================
-- SmartRide — reference data (safe to run repeatedly, safe for production)
--
-- This file deliberately contains NO users, rides, passwords or demo content: real accounts are created
-- through Supabase Auth, and the browser demo mode (VITE_DEMO_MODE=true) ships its own fictional data.
-- =============================================================================

-- Email domains that qualify for automatic campus verification (after the member confirms their inbox).
-- Keep in sync with VITE_CAMPUS_EMAIL_DOMAINS / src/config/campus.ts.
insert into public.allowed_email_domains (domain) values ('vnrvjiet.in'), ('vnrvjiet.ac.in')
on conflict (domain) do nothing;

-- Production default: demo shortcuts OFF. (Set to true only on a throwaway project you are demoing with.)
update public.app_settings set demo_mode = false where id;

-- -----------------------------------------------------------------------------
-- Making the first administrator
--
-- Administrators are never self-service: the sign-up trigger clamps the role to student/faculty/staff.
-- 1. Sign up normally (so the account exists), then
-- 2. run this once in the Supabase SQL editor (it needs the service role, which the browser never has):
--
--   update public.profiles
--      set role = 'admin', verification_status = 'verified'
--    where email = 'you@vnrvjiet.in';
--   update public.campus_verifications
--      set status = 'verified', method = 'manual_review', reviewed_at = now()
--    where user_id = (select id from public.profiles where email = 'you@vnrvjiet.in');
--
-- To demote: update public.profiles set role = 'student' where email = '...';
-- -----------------------------------------------------------------------------

-- Optional: nightly/5-minute maintenance (ride reminders, expiring unanswered requests).
-- Requires the pg_cron extension (Database → Extensions). Uncomment after enabling it:
--
--   select cron.schedule('smartride-maintenance', '*/5 * * * *', $$select public.run_maintenance()$$);
