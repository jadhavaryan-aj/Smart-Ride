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
