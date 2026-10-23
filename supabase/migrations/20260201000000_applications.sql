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
