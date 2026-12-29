PRAGMA foreign_keys = ON;
BEGIN;
create table app_settings (
  id integer primary key default 1 check (id = 1),
  -- When true, the demo verification shortcut and relaxed ride-start timing are allowed.
  -- MUST stay false in production.
  demo_mode boolean not null default false,
  updated_at text not null default CURRENT_TIMESTAMP
);
create table allowed_email_domains (
  domain text not null primary key check (domain = lower(domain) and domain not glob '* *')
);
create table profiles (
  id text not null primary key,
  full_name text not null check (length(full_name) between 2 and 60),
  email text not null collate nocase unique,
  phone text check (phone is null or length(ltrim(phone,'+')) between 10 and 15 and substr(phone,2) not glob '*[^0-9 ]*' and substr(phone,1,1) glob '[+0-9]'),
  role text not null default 'student' check (role in ('student', 'faculty', 'staff', 'admin')),
  department text check (length(department) <= 80),
  year smallint check (year between 1 and 5),
  avatar_url text check (length(avatar_url) <= 300000),
  bio text check (length(bio) <= 280),
  gender text not null default 'undisclosed' check (gender in ('female', 'male', 'non_binary', 'undisclosed')),
  verification_status text not null default 'pending' check (verification_status in ('pending', 'verified', 'rejected')),
  account_status text not null default 'active' check (account_status in ('active', 'suspended')),
  rating_avg numeric(3, 2) not null default 0,
  rating_count integer not null default 0,
  is_demo boolean not null default false,
  created_at text not null default CURRENT_TIMESTAMP,
  updated_at text not null default CURRENT_TIMESTAMP
);
create index profiles_role_idx on profiles (role);
create index profiles_verification_idx on profiles (verification_status, created_at desc);
create index profiles_created_idx on profiles (created_at desc);
create table campus_verifications (
  application_ref text, submitted_at text, review_started_at text,
  applicant_name text, applicant_dob text, document_path text, document_uploaded_at text,
  ocr_used integer not null default 0, rejection_code text,
  tags text not null default '[]' check(json_array_length(tags)<=5),
  id text not null primary key default (lower(hex(randomblob(16)))),
  user_id text not null unique references profiles (id) on delete cascade,
  method text not null check (method in ('campus_email', 'manual_review', 'demo')),
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  email_domain text not null default '',
  is_campus_email boolean not null default false,
  review_requested boolean not null default false,
  student_id_ref text check (length(student_id_ref) <= 30),
  note text check (length(note) <= 300),
  rejection_reason text check (length(rejection_reason) <= 300),
  reviewed_by text references profiles (id) on delete set null,
  reviewed_at text,
  created_at text not null default CURRENT_TIMESTAMP,
  updated_at text not null default CURRENT_TIMESTAMP
);
create index campus_verifications_status_idx on campus_verifications (status, review_requested);
create table user_preferences (
  user_id text not null primary key references profiles (id) on delete cascade,
  preferred_travel_time text not null default 'morning' check (preferred_travel_time in ('early_morning', 'morning', 'afternoon', 'evening', 'flexible')),
  preferred_ride_type text not null default 'any' check (preferred_ride_type in ('car', 'bike', 'any')),
  gender_preference text not null default 'any' check (gender_preference in ('any', 'women_only')),
  gender_preference_enabled boolean not null default false,
  smoking text not null default 'no_smoking' check (smoking in ('no_smoking', 'no_preference')),
  music text not null default 'any' check (music in ('quiet', 'soft', 'any')),
  show_department boolean not null default true,
  created_at text not null default CURRENT_TIMESTAMP,
  updated_at text not null default CURRENT_TIMESTAMP
);
create table emergency_contacts (
  id text not null primary key default (lower(hex(randomblob(16)))),
  user_id text not null references profiles (id) on delete cascade,
  name text not null check (length(name) between 2 and 60),
  phone text not null check (length(ltrim(phone,'+')) between 10 and 15 and substr(phone,2) not glob '*[^0-9 ]*' and substr(phone,1,1) glob '[+0-9]'),
  relationship text not null check (length(relationship) between 2 and 30),
  is_primary boolean not null default false,
  created_at text not null default CURRENT_TIMESTAMP,
  updated_at text not null default CURRENT_TIMESTAMP
);
create index emergency_contacts_user_idx on emergency_contacts (user_id);
create table saved_places (
  id text not null primary key default (lower(hex(randomblob(16)))),
  user_id text not null references profiles (id) on delete cascade,
  label text not null check (length(label) between 1 and 30),
  name text not null check (length(name) between 2 and 120),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  created_at text not null default CURRENT_TIMESTAMP,
  updated_at text not null default CURRENT_TIMESTAMP
);
create index saved_places_user_idx on saved_places (user_id);
create table rides (
  id text not null primary key default (lower(hex(randomblob(16)))),
  driver_id text not null references profiles (id) on delete cascade,
  origin_name text not null,
  origin_lat double precision not null check (origin_lat between -90 and 90),
  origin_lng double precision not null check (origin_lng between -180 and 180),
  destination_name text not null,
  destination_lat double precision not null check (destination_lat between -90 and 90),
  destination_lng double precision not null check (destination_lng between -180 and 180),
  departs_at text not null,
  duration_min integer not null check (duration_min between 1 and 300),
  distance_km numeric(6, 1) not null check (distance_km between 0.5 and 120),
  seats_total smallint not null check (seats_total between 1 and 6),
  seats_taken smallint not null default 0,
  seats_available smallint generated always as (seats_total - seats_taken) stored,
  vehicle_type text not null check (vehicle_type in ('car', 'bike')),
  vehicle_label text not null check (length(vehicle_label) between 2 and 60),
  smoking text not null default 'not_allowed' check (smoking in ('not_allowed', 'allowed')),
  music text not null default 'soft' check (music in ('quiet', 'soft', 'lively')),
  gender_policy text not null default 'anyone' check (gender_policy in ('anyone', 'women_only')),
  auto_accept boolean not null default false,
  recurrence text not null default '{"kind":"none","days":[],"weeks":1}',
  series_id text,
  notes text check (length(notes) <= 240),
  status text not null default 'scheduled' check (status in ('scheduled', 'driver_arriving', 'boarding', 'started', 'in_progress', 'arriving', 'completed', 'cancelled')),
  cancel_reason text check (length(cancel_reason) <= 200),
  route_geometry text,
  is_demo boolean not null default false,
  created_at text not null default CURRENT_TIMESTAMP,
  updated_at text not null default CURRENT_TIMESTAMP,
  constraint rides_seats_taken_range check (seats_taken between 0 and seats_total),
  constraint rides_bike_single_seat check (vehicle_type <> 'bike' or seats_total = 1)
);
create index rides_departs_idx on rides (departs_at);
create index rides_status_departs_idx on rides (status, departs_at);
create index rides_driver_idx on rides (driver_id, departs_at desc);
create index rides_destination_idx on rides (destination_name, departs_at);
create index rides_origin_geo_idx on rides (origin_lat, origin_lng);
create index rides_series_idx on rides (series_id) where series_id is not null;
create table ride_stops (
  id text not null primary key default (lower(hex(randomblob(16)))),
  ride_id text not null references rides (id) on delete cascade,
  position smallint not null check (position >= 0),
  kind text not null check (kind in ('origin', 'stop', 'destination')),
  name text not null check (length(name) between 2 and 120),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  eta_offset_min integer not null default 0 check (eta_offset_min >= 0),
  created_at text not null default CURRENT_TIMESTAMP,
  updated_at text not null default CURRENT_TIMESTAMP,
  unique (ride_id, position)
);
create index ride_stops_ride_idx on ride_stops (ride_id, position);
create table ride_requests (
  id text not null primary key default (lower(hex(randomblob(16)))),
  ride_id text not null references rides (id) on delete cascade,
  passenger_id text not null references profiles (id) on delete cascade,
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
  message text check (length(message) <= 240),
  match_score smallint check (match_score between 0 and 100),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'cancelled', 'expired')),
  responded_at text,
  created_at text not null default CURRENT_TIMESTAMP,
  updated_at text not null default CURRENT_TIMESTAMP
);
create unique index ride_requests_one_active_idx on ride_requests (ride_id, passenger_id) where status in ('pending', 'accepted');
create index ride_requests_ride_idx on ride_requests (ride_id, status);
create index ride_requests_passenger_idx on ride_requests (passenger_id, created_at desc);
create table ride_passengers (
  id text not null primary key default (lower(hex(randomblob(16)))),
  ride_id text not null references rides (id) on delete cascade,
  passenger_id text not null references profiles (id) on delete cascade,
  request_id text references ride_requests (id) on delete set null,
  seats smallint not null check (seats between 1 and 4),
  pickup_name text not null,
  pickup_lat double precision not null,
  pickup_lng double precision not null,
  dropoff_name text not null,
  dropoff_lat double precision not null,
  dropoff_lng double precision not null,
  status text not null default 'confirmed' check (status in ('confirmed', 'boarded', 'dropped_off', 'cancelled', 'no_show')),
  joined_at text not null default CURRENT_TIMESTAMP,
  created_at text not null default CURRENT_TIMESTAMP,
  updated_at text not null default CURRENT_TIMESTAMP,
  unique (ride_id, passenger_id)
);
create index ride_passengers_passenger_idx on ride_passengers (passenger_id, status);
create index ride_passengers_ride_idx on ride_passengers (ride_id, status);
create table ride_live_locations (
  ride_id text not null primary key references rides (id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  heading double precision not null default 0,
  progress_m integer not null default 0,
  remaining_m integer not null default 0,
  eta_min integer not null default 0,
  source text not null default 'gps' check (source in ('simulated', 'gps')),
  updated_at text not null default CURRENT_TIMESTAMP
);
create table ride_messages (
  id text not null primary key default (lower(hex(randomblob(16)))),
  ride_id text not null references rides (id) on delete cascade,
  -- Passenger half of a private driver↔passenger thread; the driver is implicit (rides.driver_id).
  thread_user_id text not null references profiles (id) on delete cascade,
  sender_id text not null references profiles (id) on delete cascade,
  body text not null check (length(body) between 1 and 500),
  read_by text not null default '[]',
  is_auto_reply boolean not null default false,
  created_at text not null default CURRENT_TIMESTAMP
);
create index ride_messages_thread_idx on ride_messages (ride_id, thread_user_id, created_at desc);
create index ride_messages_sender_idx on ride_messages (sender_id, created_at desc);
create table notifications (
  id text not null primary key default (lower(hex(randomblob(16)))),
  user_id text not null references profiles (id) on delete cascade,
  type text not null check (type in ('ride_request', 'ride_accepted', 'ride_rejected', 'ride_cancelled', 'new_message', 'ride_starting_soon', 'passenger_joined', 'driver_approaching', 'ride_completed', 'verification_update', 'report_update')),
  title text not null,
  body text not null,
  data text not null default '{}',
  read_at text,
  created_at text not null default CURRENT_TIMESTAMP
);
create index notifications_user_idx on notifications (user_id, created_at desc);
create index notifications_unread_idx on notifications (user_id) where read_at is null;
create table ratings (
  id text not null primary key default (lower(hex(randomblob(16)))),
  ride_id text not null references rides (id) on delete cascade,
  rater_id text not null references profiles (id) on delete cascade,
  ratee_id text not null references profiles (id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  punctuality smallint check (punctuality between 1 and 5),
  communication smallint check (communication between 1 and 5),
  driving smallint check (driving between 1 and 5),
  respect smallint check (respect between 1 and 5),
  review text check (length(review) <= 280),
  created_at text not null default CURRENT_TIMESTAMP,
  constraint ratings_not_self check (rater_id <> ratee_id),
  -- One rating per person per ride: prevents double-rating.
  unique (ride_id, rater_id, ratee_id)
);
create index ratings_ratee_idx on ratings (ratee_id, created_at desc);
create table reports (
  id text not null primary key default (lower(hex(randomblob(16)))),
  reporter_id text not null references profiles (id) on delete cascade,
  target_user_id text references profiles (id) on delete set null,
  ride_id text references rides (id) on delete set null,
  category text not null check (category in ('safety', 'harassment', 'reckless_driving', 'no_show', 'fake_profile', 'other')),
  details text not null check (length(details) between 10 and 1000),
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  -- Lets the admin queue sort "needs attention first" in one indexed ORDER BY.
  status_rank smallint generated always as (case status when 'open' then 0 when 'reviewing' then 1 when 'resolved' then 2 else 3 end) stored,
  resolution_note text check (length(resolution_note) <= 500),
  resolved_by text references profiles (id) on delete set null,
  resolved_at text,
  created_at text not null default CURRENT_TIMESTAMP,
  updated_at text not null default CURRENT_TIMESTAMP
  -- "has a subject" is enforced when a report is filed (RLS insert policy), not as a table constraint:
  -- deleting a reported member nulls target_user_id and must not be blocked by an old report.
);
create index reports_status_idx on reports (status_rank, created_at desc);
create index reports_target_idx on reports (target_user_id) where target_user_id is not null;
create table audit_log (
  ip_address text, target_application_id text references campus_verifications(id) on delete set null,
  id text not null primary key default (lower(hex(randomblob(16)))),
  actor_id text references profiles (id) on delete set null,
  action text not null,
  target_id text,
  detail text,
  created_at text not null default CURRENT_TIMESTAMP
);
create index audit_log_created_idx on audit_log (created_at desc);
create unique index campus_verifications_ref_key on campus_verifications (application_ref) where application_ref is not null;
create index campus_verifications_queue_idx on campus_verifications (review_requested, status, submitted_at desc);
create index audit_log_target_idx on audit_log (target_id, created_at desc);
create table rate_limit_events (
  id integer primary key,
  bucket text not null,
  subject text not null,
  created_at text not null default CURRENT_TIMESTAMP
);
create index rate_limit_events_lookup on rate_limit_events (bucket, subject, created_at desc);
create table notification_outbox (
  id text not null primary key default (lower(hex(randomblob(16)))),
  user_id text references profiles (id) on delete cascade,
  channel text not null check (channel in ('email', 'sms')),
  template text not null check (length(template) <= 60),
  to_address text not null check (length(to_address) <= 254),
  subject text check (length(subject) <= 200),
  body text not null check (length(body) <= 1500),
  link text check (length(link) <= 500),
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0,
  last_error text,
  created_at text not null default CURRENT_TIMESTAMP,
  sent_at text
);
create index notification_outbox_queue_idx on notification_outbox (status, created_at);
INSERT INTO app_settings(id) VALUES (1);
COMMIT;
