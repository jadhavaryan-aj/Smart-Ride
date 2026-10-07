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
