# SmartRide

**Your campus. Your route. Your ride.**
Verified campus ride-pooling for **VNR Vignana Jyothi Institute of Engineering & Technology (VNRVJIET), Hyderabad** — students, faculty and staff share the commute between Nallagandla, Lingampally, Miyapur and the Bachupally campus, and stay safe doing it — **completely free, with no fares, fees or commission.**

> **Powered by AJ**

SmartRide is a working product, not a prototype: sign up, get verified, offer and find rides, get *explained* matches, request a seat, chat, follow the ride live, rate each other, see your impact — and, as an administrator, review users, rides, reports and analytics. It runs **out of the box in a self-contained demo mode** (no accounts or API keys needed) and switches to a real **Supabase** backend (Postgres, Auth, Realtime, Row Level Security) by setting two environment variables.

| | |
|---|---|
| ![Landing page — screenshot placeholder](docs/screenshots/landing.png) | ![Find a ride with match explanations — screenshot placeholder](docs/screenshots/find-ride.png) |
| ![Offer-ride wizard — screenshot placeholder](docs/screenshots/offer-ride.png) | ![Live ride — screenshot placeholder](docs/screenshots/live-ride.png) |
| ![Admin dashboard — screenshot placeholder](docs/screenshots/admin.png) | ![Mobile layout — screenshot placeholder](docs/screenshots/mobile.png) |

*(Screenshots are placeholders — drop PNGs into `docs/screenshots/` after your first run.)*

---

## Contents

1. [Quick start (demo mode)](#quick-start-demo-mode)
2. [Features](#features)
3. [Architecture](#architecture)
4. [Tech stack](#tech-stack)
5. [Project structure](#project-structure)
6. [Database schema](#database-schema)
7. [Security model](#security-model)
8. [Environment variables](#environment-variables)
9. [Supabase setup](#supabase-setup)
10. [Map API setup](#map-api-setup)
11. [Demo mode](#demo-mode)
12. [Testing](#testing)
13. [Deployment (Vercel)](#deployment-vercel)
14. [Swapping the backend (Spring Boot / FastAPI)](#swapping-the-backend-spring-boot--fastapi)
15. [Known limitations](#known-limitations)
16. [Roadmap](#roadmap)

---

## Quick start (demo mode)

Requires Node.js 20.19+ (or 22.12+).

```bash
npm install
npm run dev
```

Open <http://localhost:5173>. With no Supabase variables set, SmartRide runs on the **local demo backend**: a fictional campus (20+ members and 20+ rides) stored in your browser, with simulated drivers who answer requests and messages.

On **/login**, pick a persona under *Try a demo account* — there are no passwords to remember:

| Persona | Role | Good for |
|---|---|---|
| **Ananya Reddy** | Student passenger | Find a ride → see why it matched → request → chat → rate |
| **Aryan Jadhav** | Student driver (42 completed rides, ≈4.8★) | Offer a ride, accept requests, run the live-ride flow |
| **Dr. Kiran Varma** | Faculty | Faculty/staff experience |
| **SmartRide Admin** | Administrator | Dashboard, users, rides, reports, analytics |
| **Naveen Babu** | New member, verification *pending* | Campus verification flow |

Or create your own account at **/signup** (use a password you choose; demo accounts live only in your browser). Use **Switch demo user** or **Reset demo data** in the demo bar at the top of the app to switch persona or start over.

Other commands:

```bash
npm run build       # type-check + production build
npm run preview     # serve the production build
npm run typecheck   # TypeScript (strict)
npm run lint        # ESLint
npm test            # all tests (UI, logic, database policies)
```

---

## Features

**Public:** landing page with an animated Nallagandla → Lingampally → VNRVJIET route, how-it-works, about, popular campus routes, safety information.

**Members**
- **Campus verification** — a campus-domain email is recognised instantly ("Campus email detected ✓") and verified only once the inbox is confirmed; any other address goes to manual review by an administrator. Status is `Pending / Verified / Rejected`. Nobody is silently verified.
- **Find a ride** — place search, date/time with *depart-at* or *arrive-by*, and filters (seats, vehicle, women-only, smoking/music, driver rating, departure window). Debounced search, paginated results, skeleton/empty/error states.
- **Smart matching** — every ride gets a 0–100 score from route similarity (40%), pickup proximity (25%), time compatibility (20%) and preferences (15%), with a plain-language explanation ("Passes within 400 m of your pickup · leaves 6 min before you need to be there"). Rides that miss are explained too, with suggestions ("Try expanding your departure window").
- **Smart pickup** — recommended pickup point with walking distance and the driver's extra detour, or choose your own location.
- **Offer a ride** — 6-step wizard (route, date/time, seats, preferences, preview, publish) with recurring rides. There is nothing to price: every ride is free.
- **Requests** — instant-confirm or driver-approval, with seat accounting that cannot oversell a ride.
- **Ride details, live ride mode** — Upcoming → Driver arriving → Boarding → Ride started → In progress → Arriving → Completed, with a map and ETA. Location is *clearly labelled* as simulated or GPS.
- **Ride chat** — private driver ↔ passenger threads with timestamps, read state and online presence.
- **Notification centre** — ride requests, acceptances, cancellations, messages, reminders, driver approaching, completion, verification and report updates.
- **Ratings** — 1–5 stars with punctuality / communication / driving / respect, optional review, one rating per person per ride.
- **Safety centre** — *Share ride status*, *Emergency* (shows the real national numbers and your saved contacts — **it never pretends to contact emergency services**), *Report an issue*, emergency contacts and saved places.
- **Free for everyone** — there are no prices anywhere: no fares, fees, commission, payments or money fields in the app or the database. Drivers offer seats as a favour; the only things a ride has are a route, a time and seats.
- **Impact** — rides shared, vehicles avoided, distance and CO₂ avoided, always labelled as *estimates* with the method one tap away.

**Administrators** — overview metrics, rides/users/reports tables, analytics (rides over time, popular routes, peak departure times, user growth, completion rate, anonymised density map that suppresses small cells), verification review, suspend/reinstate (a suspension cancels the member's rides and bookings), report resolution with an audit trail.

**Quality** — mobile-first with bottom navigation, light/dark aware tokens, motion that respects *reduced motion*, keyboard/screen-reader semantics, safe error messages, debounced search and pagination throughout.

---

## Architecture

```
                         ┌───────────────────────────────────────────────┐
  React UI (pages,       │              SmartRideApi  (src/types/api.ts)  │
  features, components)  │  auth · profiles · verification · rides ·      │
        │                │  requests · messages · notifications ·         │
        ▼                │  ratings · reports · safety · live · admin ·   │
  TanStack Query hooks ─▶│  realtime                                      │
                         └──────────────┬─────────────────┬──────────────┘
                                        │                 │
                  ┌─────────────────────▼───┐   ┌─────────▼──────────────────────┐
                  │  Local demo backend     │   │  Supabase adapter              │
                  │  src/services/local     │   │  src/services/supabase         │
                  │  (localStorage + tabs)  │   │  PostgREST + RPC + Realtime    │
                  └─────────────────────────┘   └─────────┬──────────────────────┘
                                                          │
                                       ┌──────────────────▼───────────────────┐
                                       │  Postgres: tables · RLS · column     │
                                       │  grants · SECURITY DEFINER functions │
                                       │  supabase/migrations                  │
                                       └──────────────────────────────────────┘
```

- **One contract, two backends.** The UI depends only on `SmartRideApi`. `createApi()` (`src/services/index.ts`) picks the demo backend or Supabase at startup, so no screen knows which it talks to — and a future Spring Boot / FastAPI service is a third implementation, not a rewrite.
- **Shared pure logic.** Matching, pickup analysis, impact, validation (Zod), permissions, analytics, recurrence, route geometry and sanitisation live in `src/lib` and are reused by the UI, the demo backend, the Supabase adapter and the tests. `src/lib/permissions.ts` is mirrored by the database's policies and functions — and the database tests prove it.
- **The database is the authority.** In Supabase mode the browser is just another client: Row Level Security decides what it can read, column-level grants decide what it can change, and every multi-step change (create ride, request, accept, cancel, advance, rate, admin actions) is a `SECURITY DEFINER` function that re-checks the caller and locks the ride before touching seats.
- **Maps behind an interface.** `MapServices` (geocoding + routing) and a map renderer chosen at runtime: Google Maps by default (full JavaScript API with a key; without one, Google's keyless route embed or Google tiles under our own overlay), Mapbox on request, and an offline SVG map only when explicitly selected.
- **Realtime.** Demo: `BroadcastChannel` between tabs (open two tabs as driver and passenger and watch chat, requests and live location sync). Supabase: `postgres_changes` (filtered by RLS) and Presence.

---

## Tech stack

React 19 · TypeScript (strict, no `any`) · Vite · Tailwind CSS v4 · Google Maps · Radix UI primitives with shadcn-style components · Lucide icons · Motion · TanStack Query · React Hook Form + Zod · Recharts · Supabase (Postgres, Auth, Realtime, Storage) · Vitest + Testing Library · PGlite (real Postgres in the test process) · Vercel.

---

## Project structure

```
src/
  app/          providers (api, auth, query client), route guards, navigation
  components/   ui/ (design system) · common/ · brand/ · layout/ · maps/ · rides/
  config/       env, campus (name, domains, default routes), places, rules (weights, limits)
  features/     auth · find-ride · offer-ride · rides · my-rides · requests · live · chat ·
                ratings · safety · profile · settings · routes · dashboard · admin · landing
  hooks/        query keys, data & mutation hooks, realtime sync, utilities
  lib/          matching · pickup · impact · validation · permissions · analytics ·
                recurrence · routing · geo · time · sanitize · rateLimit · errors · maps/
  pages/        one file per route (admin/ for the admin area)
  services/
    local/      demo backend (db, realtime bus, bots, seed, one file per service)
    supabase/   Supabase adapter (accounts, rides, community, admin, realtime, rows, errors)
  types/        domain model + the SmartRideApi contract
supabase/
  migrations/   schema → RLS → functions   (run in this order)
  seed.sql      reference data only (campus domains) + how to create the first admin
tests/db/       migration, RLS and RPC tests on PGlite + frontend↔SQL contract test
```

---

## Database schema

Defined in `supabase/migrations/20260101000000_schema.sql`. Coordinates are plain `double precision` lat/lng (PostGIS-ready, see [Roadmap](#roadmap)).

```mermaid
erDiagram
  profiles ||--|| campus_verifications : "verified by"
  profiles ||--|| user_preferences : has
  profiles ||--o{ emergency_contacts : keeps
  profiles ||--o{ saved_places : keeps
  profiles ||--o{ rides : drives
  rides ||--|{ ride_stops : "route"
  rides ||--o{ ride_requests : receives
  profiles ||--o{ ride_requests : makes
  ride_requests ||--o| ride_passengers : "accepted as"
  rides ||--o{ ride_passengers : carries
  rides ||--o| ride_live_locations : "live position"
  rides ||--o{ ride_messages : "chat"
  rides ||--o{ ratings : "rated after"
  profiles ||--o{ notifications : receives
  profiles ||--o{ reports : files
```

| Table | Purpose |
|---|---|
| `profiles` | Identity, role (`student/faculty/staff/admin`), verification + account status, rating aggregate. Private — see `public_profiles` view. |
| `campus_verifications` | Method (`campus_email / manual_review / demo`), status, review request, ID reference, reviewer. |
| `user_preferences` | Travel-time, vehicle, gender and smoking/music preferences, "show my department". |
| `emergency_contacts`, `saved_places` | Strictly personal; capped at 3 and 10. |
| `rides`, `ride_stops` | Offered rides (generated `seats_available`, CHECK constraints) and their ordered stops with ETA offsets. |
| `ride_requests` | A passenger's request (pickup, walking distance, detour, match score). One active request per person per ride. |
| `ride_passengers` | Confirmed seats and boarding/drop-off state. |
| `ride_live_locations` | Latest position per active ride (`simulated` or `gps`). |
| `ride_messages` | Private driver ↔ passenger threads with `read_by`. |
| `notifications` | Per-member inbox (11 types). |
| `ratings` | Unique per (ride, rater, ratee); aggregate kept by trigger. |
| `reports`, `audit_log` | Safety reports (sorted needs-attention-first) and an admin-only action log. |
| `app_settings`, `allowed_email_domains` | `demo_mode` guard and the campus domain list. |

Views: `public_profiles` (what other members may see — no email, phone or gender) and `public_reviews` (first name + initial only).

---

## Security model

| Concern | How it is handled |
|---|---|
| **Authorisation** | RLS is on for every table; clients get *no* insert/delete on rides, requests, passengers, messages, ratings or live locations. Column-level grants stop members changing `role`, `verification_status`, `rating_*`, `status`, `seats_*` or ownership even on their own rows. |
| **Verification** | The sign-up trigger clamps `role` (nobody self-assigns `admin`); a campus email verifies only after Auth confirms the inbox; there is no client-writable verification column. |
| **Admin** | Admin functions call `_require_admin()`; first admin is created from the SQL editor (see `supabase/seed.sql`). Administrators **cannot read private chats** — message policies exclude them. |
| **Privacy** | Emergency contacts and saved places are visible only to their owner (not even admins). Other members see `public_profiles`; admin analytics receive compact, name-free facts and density cells under 3 rides are suppressed. |
| **Demo shortcuts** | `demo_verify_me()` and relaxed ride-start timing work only when `app_settings.demo_mode = true`, which only the project owner can change (SQL editor / service role). |
| **Abuse** | Server-side rate limits (messages 20/min, reports 5/h, requests 8/min, location publishes 2/s) via triggers/functions; the browser limiter is only a courtesy and is swappable (`src/lib/rateLimit.ts`). |
| **Input** | Zod validation in the UI and again in the backend; control characters stripped and lengths capped in SQL; CHECK constraints on every enum and range. |
| **Secrets** | Only `VITE_*` values reach the browser (URL + anon key). The service-role key is never used by the app. |
| **Errors** | Our SQL raises friendly messages with stable SQLSTATEs (`28000`, `42501`, `P0002`, `P0001`, `53400`); the adapter passes those through and replaces anything the database engine wrote with a generic message. |
| **Emergency** | The Safety centre never claims to contact emergency services. It shows real numbers (112 / 1091), lets you call them yourself, and shares ride status with *your* contacts. |

---

## Environment variables

Copy `.env.example` to `.env.local`. Only `VITE_*` variables are bundled.

| Variable | Required | Description |
|---|---|---|
| `VITE_SUPABASE_URL` | for Supabase mode | Project URL, e.g. `https://abcd.supabase.co`. |
| `VITE_SUPABASE_ANON_KEY` | for Supabase mode | The **anon** public key. Safe to expose *because* of RLS. Never the service-role key. |
| `VITE_DEMO_MODE` | no | `true` forces the local demo backend even when Supabase is configured. Default: demo whenever Supabase is not configured. |
| `VITE_ENABLE_DEMO_VERIFICATION` | no | `true` shows the clearly marked "verify instantly" shortcut on Supabase. The database must also have `app_settings.demo_mode = true`. Leave off in production. |
| `VITE_DEMO_LATENCY_MS` | no | Simulated latency in demo mode (default 120; `0` disables). |
| `VITE_MAP_PROVIDER` | no | `google` (default), `mapbox` or `mock` (offline map). |
| `VITE_GOOGLE_MAPS_API_KEY` | recommended | Browser key for the Google Maps JavaScript API (enable *Maps JavaScript API* + *Directions API*; restrict by HTTP referrer). Without it, single-route maps use Google's keyless embed. |
| `VITE_GOOGLE_MAP_ID` | no | Cloud Map ID for advanced markers; `DEMO_MAP_ID` is used when empty (fine for development). |
| `VITE_MAP_API_KEY` | for Mapbox | Public Mapbox token (`pk.*`), URL-restricted. Only used with `VITE_MAP_PROVIDER=mapbox`. |
| `VITE_CAMPUS_EMAIL_DOMAINS` | no | Comma-separated campus email domains (default `vnrvjiet.in,vnrvjiet.ac.in`). Keep `allowed_email_domains` in the database in sync. |
| `VITE_COLLEGE_LAT`, `VITE_COLLEGE_LNG` | no | Campus coordinates (default 17.5397, 78.3866). |

To re-target another institution, edit `src/config/campus.ts` (name, location, domains, default routes) — nothing else hardcodes VNRVJIET.

---

## Supabase setup

1. **Create a project** at [supabase.com](https://supabase.com).
2. **Create the database — one paste.** Open *SQL Editor → New query*, paste the whole of [`supabase/setup.sql`](supabase/setup.sql) and press **Run**. It is generated from the migrations and the seed (`npm run db:bundle` regenerates it; a test fails if it drifts) and refuses to run twice, so a repeat can't half-apply.

   *Prefer the CLI?* `npx supabase link --project-ref <ref>` then `npx supabase db push` applies `supabase/migrations/*`, and you run `supabase/seed.sql` once.
3. **Auth settings** (*Authentication → Providers → Email*): keep **Confirm email** *on* — campus verification depends on it. Under *URL Configuration* set the **Site URL** to your deployed URL (and `http://localhost:5173` for local work) and add `…/verify` and `…/login` to the redirect allow-list.
4. **Environment:** put the project URL and anon key (*Project Settings → API*) in `.env.local`:
   ```
   VITE_SUPABASE_URL=https://<ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon key>
   ```
   Restart `npm run dev` after editing `.env.local`. Then **check the project**: `npm run supabase:check` uses only that public key — the same access the browser has — to confirm the tables exist, that signed-out visitors are refused everywhere private, and that email confirmation is on. It reads and attempts a few forbidden things; it never writes.
5. **Create the first administrator.** Sign up normally, then run in the SQL editor (see `supabase/seed.sql`):
   ```sql
   update public.profiles set role = 'admin', verification_status = 'verified' where email = 'you@vnrvjiet.in';
   update public.campus_verifications set status = 'verified', method = 'manual_review', reviewed_at = now()
    where user_id = (select id from public.profiles where email = 'you@vnrvjiet.in');
   ```
6. **Realtime** is wired by the schema migration (notifications, messages, rides, requests, passengers and live locations join the `supabase_realtime` publication).
7. **Avatars (optional):** the RLS migration creates a public `avatars` bucket with per-member folder policies when Storage is available. Without it, small photos are stored inline.
8. **Reminders (optional):** enable the `pg_cron` extension, then `select cron.schedule('smartride-maintenance', '*/5 * * * *', $$select public.run_maintenance()$$);` — sends "ride starting soon" notifications and expires unanswered requests.
9. **Trying it without email confirmation** (throwaway project only): set `update public.app_settings set demo_mode = true;` and `VITE_ENABLE_DEMO_VERIFICATION=true` to expose the clearly labelled instant-verify button. **Never in production.**

---

## Map API setup

**Every map in SmartRide is a Google map.** What is drawn on top, and how interactive it is, depends on whether you add a key:

| Setup | What you get |
|---|---|
| **No key** (works immediately) | **Single-route views** — ride details, the live ride, the offer-ride preview, the landing page, and the Routes page (pick a route with the chips) — are Google's own route map, embedded: road-snapped route, named pins, and the live ride re-centres on the driver every ~20 s. **Everything else** — the pickup picker (tap to drop a pin), the campus-corridor overview, the admin heat map — is Google's map as the base layer with SmartRide's markers, heat cells and tap handling laid over it using the same projection Google uses. Because Google's frame cannot be driven from outside, panning and zooming there are SmartRide's own: drag, the +/− buttons, or the keyboard (arrows, +/−, Enter to drop a pin at the centre); each move loads fresh Google tiles at the new view. |
| **With `VITE_GOOGLE_MAPS_API_KEY`** | The full, fully interactive Maps JavaScript API everywhere: pinch/scroll zoom, routes snapped to real roads (Directions), all routes at once, a live driver marker that moves smoothly, the anonymised density cells, and real-road distance, duration and traffic in the offer wizard (so the trip's distance and time are realistic). |

**Getting a key**

1. In [Google Cloud Console](https://console.cloud.google.com/) create or pick a project and **enable billing** (Maps has a monthly free credit; a campus pilot sits well inside it).
2. *APIs & Services → Library*: enable **Maps JavaScript API** and **Directions API**.
3. *Credentials → Create credentials → API key*. Restrict it: **Websites** (HTTP referrers) = your production URL and `http://localhost:5173/*`, and **API restrictions** = the two APIs above.
4. Put it in `.env.local`:
   ```
   VITE_GOOGLE_MAPS_API_KEY=<your key>
   ```
5. Optional: create a Map ID (*Google Maps Platform → Map Management*) for custom styling and set `VITE_GOOGLE_MAP_ID`.

Safety nets: if the key is wrong or restricted, or the script is blocked, the map steps down automatically (full API → keyless embed / Google-tiles-with-overlay) and the page keeps working; a map failure can never take the page down. The key is a *browser* key by design — protect it with the referrer and API restrictions above, never with secrecy.

**Other providers.** `VITE_MAP_PROVIDER=mapbox` + `VITE_MAP_API_KEY=pk.…` still works (Mapbox GL loaded from its CDN on demand), and `mock` forces the built-in offline SVG map (also what the automated tests use). New providers plug in by implementing `MapServices` (`src/lib/maps`) plus a renderer beside `src/components/maps/GoogleMap.tsx`.

Place *search* stays on the built-in campus-area gazetteer (it never fails and needs no billing); swapping in Google Places autocomplete is on the roadmap.

---

## Demo mode

Demo mode is the default whenever Supabase variables are absent (or `VITE_DEMO_MODE=true`). Everything is fictional and stored in your browser:

- 20+ fictional members (`@demo.smartride.invalid` addresses, no phone numbers) and 20+ rides across the real campus corridors, regenerated relative to *today* so there is always something upcoming.
- **Simulated drivers:** demo drivers accept requests after a few seconds, send canned replies (marked as automatic), and run their own rides — only while someone is signed in, and only in demo mode. Toggle them under **Settings → Demo tools**.
- **Live ride:** *Start a live demo ride* (Settings → Demo tools) creates a ride you can watch on the map. The driver's position is **simulated and says so** on screen (the map itself is Google's); drivers can switch to real GPS.
- **Two tabs, two people:** sign in as the driver in one tab and the passenger in another — chat, requests and presence sync live via `BroadcastChannel`.
- **Failure testing:** Settings → Demo tools can inject network failures to see the error states.
- **Reset:** *Reset demo data* (demo bar) restores the seed.

Demo verification is clearly marked ("Demo mode — no email is actually sent"). Self-created demo accounts use the password you pick; nothing is hardcoded, and no credentials ship in the repository.

---

## Testing

```bash
npm test
```

**369 tests** across 14 files:

| Suite | Count | What it proves |
|---|---|---|
| `src/lib/*.test.ts` | logic | Matching and its explanations, time compatibility, route scoring, ride validation, permissions, geo/impact/recurrence/rate-limiter/sanitisation, lifecycle. |
| `src/services/local/localApi.test.ts` | 42 | The demo backend end to end: auth, verification, offering, requesting, seat accounting, cancellation, chat privacy, ratings, suspension, rate limits. |
| `src/test/flows.test.tsx` | 28 | Real UI flows with Testing Library (sign-up → verify → offer → search → request → chat → rate, admin). Fails on React key or render-loop warnings. |
| `tests/db/rls.test.ts`, `rpc.test.ts` | 117 | The **real SQL migrations on PGlite** (Postgres in-process): sign-up trigger, RLS isolation, column-grant denials, anonymous access, suspended-member lockout, admin authorisation, every ride/request/lifecycle/messaging/rating function including overselling, rate limits, privacy of chats and live location. |
| `tests/db/contract.test.ts` | 23 | Every `rpc(...)` call in the Supabase adapter matches an existing SQL function's parameters and is executable by members; internal helpers are not. |
| `tests/db/bundle.test.ts` | 3 | `supabase/setup.sql` (the one-paste database file) is exactly the migrations + seed, applies cleanly to a fresh database, and refuses to run twice. |
| `src/services/supabase/adapter.test.ts` | 23 | Adapter argument mapping, sanitisation, error translation (no engine messages leak) and row mappers, against a fake client. |
| `src/components/maps/maps.test.ts`, `src/lib/webMercator.test.ts` | 21 | Google embed URLs (named places, focused route, driver start, escaping), which map renderer is chosen and how it steps down, and the web-mercator projection used to lay markers and tap handling over Google's tiles. |

Also: `npm run typecheck` (strict TS) and `npm run lint` (no `any`) are clean.

---

## Deployment (Vercel)

**Live:** https://smartride-beta.vercel.app — runs on a real Supabase project (`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set in Vercel), so accounts, rides and chat are shared. Remove those two variables and redeploy to fall back to the browser-only demo backend.

1. Push the repo and import it in Vercel (framework preset: **Vite**). `vercel.json` already provides the SPA rewrite, security headers (`X-Frame-Options`, `nosniff`, referrer and permissions policy) and long-lived asset caching.
2. Add the environment variables from the table above (at minimum `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`).
3. Add the Vercel URL to Supabase *Authentication → URL Configuration*.

**Production checklist**
- [ ] `app_settings.demo_mode` is `false` and `VITE_ENABLE_DEMO_VERIFICATION` is unset.
- [ ] *Confirm email* is on; SMTP is configured (Supabase's built-in sender is rate-limited — use your own for real traffic).
- [ ] Only the anon key is in Vercel — no service-role key anywhere in the frontend.
- [ ] At least one administrator exists; the pg_cron maintenance job is scheduled.
- [ ] Google Maps key restricted to your production URL and to the Maps JavaScript + Directions APIs (Mapbox token likewise, if used).
- [ ] `allowed_email_domains` matches `VITE_CAMPUS_EMAIL_DOMAINS`.

---

## Swapping the backend (Spring Boot / FastAPI)

Implement `SmartRideApi` (`src/types/api.ts`) against your service and return it from `createApi()`; no screen changes. The Supabase adapter shows the shape: reads map to endpoints, and each `rpc(...)` call in `src/services/supabase` is one transactional command your backend should expose (`create_ride`, `request_ride`, `respond_to_request`, `cancel_request`, `leave_ride`, `cancel_ride`, `advance_ride`, `publish_live_location`, `send_message`, `mark_thread_read`, `submit_rating`, `submit_manual_review`, `admin_*`). The authorisation rules to re-implement are written down once in `src/lib/permissions.ts`; the SQL in `supabase/migrations/*_functions.sql` is the executable reference, and `tests/db` is a ready-made behaviour spec to port.

---

## Known limitations

Being upfront about what this is and is not:

- **The Supabase adapter has not been exercised against a live Supabase project** in the environment this was built in (no credentials). What *is* verified: the SQL (117 tests on a real Postgres engine), every RPC call against the SQL signatures, the adapter's argument mapping and error handling, and the whole UI on the demo backend. Expect to fix small PostgREST/query details on first contact with a real project — start by running the flows in [Supabase setup](#supabase-setup) step 9 on a throwaway project.
- **The Google Maps JavaScript API path has not been run with a real key** (none was available). The keyless embed, the fallback ladder (rejected key → keyless embed or Google-tiles overlay) and the URL building are verified in the browser and by tests; the key-based renderer is type-checked and its failure handling was exercised with a deliberately invalid key. Mapbox is likewise untested without a key.
- **Without a key, Google's embed is not an official API and is less interactive.** It is the same embed Google's *Share → Embed a map* produces, and it works today, but Google could change it — add a key to rely on the supported API. Single-route views show Google's directions card inside the frame and re-centre on the live driver rather than showing our pin. In the overlay views (picker, corridor, heat map) pan/zoom are ours and each move reloads the Google tiles, so they are a little less fluid than the real API; the projection is verified against Google's own labels, but a key is the way to get a perfectly smooth map.
- **Matching runs in the browser** over a bounded window (next ~2 weeks, ≤ 500 rides). Fine for a campus; at larger scale move candidate selection into SQL (PostGIS) and keep the scoring function shared.
- **No payments, by design.** SmartRide is free: it stores no prices and moves no money. If you later want fuel-cost sharing or payments, that is a deliberate new feature, not a toggle.
- **Notifications are in-app only** (plus Supabase Auth emails). No push or SMS/email digests.
- **Presence channels are not private**; chat *content* is protected by RLS, but "is online" could be observed by someone who knows both ids. Enable private Realtime channels for stricter privacy.
- **Admin analytics** are computed in the browser from compact facts (up to 20 000 rides/profiles); use SQL views at larger scale.
- **Live location** is GPS from the driver's browser tab (needs the tab open) or simulated, not a background tracking service.
- **No end-to-end browser tests** (Playwright); UI flows are covered with Testing Library.
- Testimonials on the landing page are labelled placeholders; landing statistics are labelled demo values.

---

## Roadmap

- Run the Supabase flows against a staging project and add Playwright end-to-end tests.
- PostGIS: add `geography(Point,4326)` generated columns + GiST indexes on `rides`, move candidate search and corridor matching into SQL.
- Web push and email notifications (Supabase Edge Functions + `run_maintenance`).
- Private Realtime channels with authorisation on presence.
- Recurring-ride management (edit series), waitlists, favourite drivers.
- Admin: CSV export, verification queue SLAs, materialised analytics views.
- Multi-campus support (campus table + per-campus domains and default routes).
- Native wrappers (Capacitor) for background location.

---

<p align="center"><strong>SmartRide</strong> — Smarter campus travel, together.<br/><em>Powered by AJ</em></p>
