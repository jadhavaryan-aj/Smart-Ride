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
