# Smart Ride

Smart Ride is a campus ride-sharing app for VNRVJIET. React talks to a local Node.js API. Accounts, ID reviews, rides, messages and sessions live in SQLite on your Mac.

## Run on your Mac

Use Node.js 24 and npm. From the project folder run `npm ci` once, then `npm run dev`. Open the localhost URL it prints. The default is http://localhost:5173. The command starts both the API and the web app. Running Vite by itself starts only the web app.

The database lives at `~/Library/Application Support/SmartRide/smartride.sqlite`. SQLCipher protects the file using a separate login Keychain entry on macOS. Run `npm run db:init` only for a new installation. If the file disappears, restore a verified backup. Standard SQLite cannot open this database. Set the server environment variable `SMARTRIDE_DB` to an absolute file path outside the web project to use a separate database. The browser has no database credentials. Previous browser demo records are not imported.

## First administrator

1. Register your own account in the app. Confirm that you can sign in with its password.
2. In a second terminal in this folder run `npm run admin -- your-email@example.com` using the address you registered. This grants administrator access, verifies the account and revokes existing sessions. Only promote accounts you control. Email ownership is not checked by a mail provider.
3. Sign in again. Review other members’ ID applications in the admin area. Registration alone does not allow offering or joining rides.

To recover an account, the Mac owner can run `npm run reset-password -- your-email@example.com` in a private terminal. This replaces the password, prints the new one once and revokes sessions. There is no outbound mail or SMS service.

## Storage and operation

- `server/start.mjs` starts the local server. `server/api.mjs` accepts same-origin JSON requests at `/api`. `src/services/index.ts` connects the UI to these endpoints. The service logic in `src/services/local` runs on the server. Test fixtures use a separate in-memory adapter.
- `database/schema.sql` initializes the ride tables. `server/store.mjs` adds credentials, sessions and documents and writes changed rows in SQLite transactions. The adapter loads the small local dataset into memory per operation. It is designed for one local instance.
- Passwords use salted scrypt. The browser gets a seven-day HttpOnly session cookie. The database stores token digests. Sign-out revokes the current session. The administrator tool and password reset require local filesystem access.
- Messages and locations refresh by polling. Online presence is limited to tabs in the same browser. Maps may contact an external provider. Set `VITE_MAP_PROVIDER=mock` in `.env.local` for built-in maps.
- Keep this server on localhost. The live database uses @signalapp/sqlcipher (AGPL-3.0-only). The local recovery kit uses an independent AES-256-GCM key for portable .srb archives. Keep the updated kit off-device and separate from the snapshots. Use the kit’s restore.mjs to re-encrypt restored data with the destination Mac’s Keychain key. Raw copies of the encrypted database require the original Keychain key. Keep the backup runtime in sync with server/cipher.mjs, keychain.mjs and snapshot.mjs when changing the schema or driver.
- Run `npm test` for UI and domain tests, `npm run test:server` for a temporary SQLite integration test, and `npm run lint` for lint checks. Run `npm run build` then `npm run preview` to try the built UI with the API. A static upload of `dist` alone cannot run the backend.

## Features

**Public:** landing page with an animated Nallagandla → Lingampally → VNRVJIET route, how-it-works, about, popular campus routes, safety information.

**Members**
- **Campus verification** — members submit an ID photo for administrator review.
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

**Administrators** — an **ID-review queue** (filters, bulk approve / send back with standard reasons, tags, session-bound 15-minute document links, audit history, processing-time metrics — see [ID-review applications](#id-review-applications)), overview metrics, rides/users/reports tables, analytics (rides over time, popular routes, peak departure times, user growth, completion rate, anonymised density map that suppresses small cells), verification review, suspend/reinstate (a suspension cancels the member's rides and bookings), report resolution with an audit trail.

**Quality** — mobile-first with bottom navigation, light/dark aware tokens, motion that respects *reduced motion*, keyboard/screen-reader semantics, safe error messages, debounced search and pagination throughout.

---

## Languages, accessibility and offline use

- **Languages** — English, **हिन्दी** and **తెలుగు**, chosen from the language menu in the header (and in *Settings*); the choice is remembered, `<html lang>` follows it so screen readers pick the right voice, and a language with a missing string falls back to English. Text lives in `src/i18n/locales/*.json`; `t()` keys are type-checked against `en.json`, and a test fails if the Hindi or Telugu file is missing a key or a `{{placeholder}}`. *The Hindi and Telugu texts are drafted translations and should be read over by a native speaker before relying on them.* Translated so far: navigation, footer, landing hero, log in / sign up, settings, the ID-application flow and the tracking page; the administrator console and the other pages are English.
- **Text size** — *Settings → Language, text size and app* scales every size in the interface (100 / 112 / 125 %) and is remembered on the device.
- **WCAG 2.1 AA habits** — every form field has a visible label, errors are tied to their field (`aria-describedby` / `aria-invalid`) and announced politely, steps and the timeline expose their state to assistants, the file picker works with the keyboard, and all motion respects *reduced motion*. An automated axe-core scan covers the track page, sign-up, the application wizard, settings and the administrator queue; a test also checks the colour tokens meet 4.5:1 for text (`tests/contrast.test.ts`). Automated checks catch only part of what matters — a manual screen-reader and keyboard pass is still advisable.
- **Installable and offline-tolerant (PWA)** — production builds register a service worker (`vite-plugin-pwa`) that caches the app shell, so SmartRide opens and shows cached pages with no connection, and a banner says when you are offline. Live data, sign-in and ID documents and map hosts are **never** cached. *Settings → Language, text size and app* offers **Install app** where the browser supports it (Chrome/Edge/Android; on iPhone use *Share → Add to Home Screen*). Offline you can read what was already loaded; changes need a connection — there is no offline write queue.
- **Skeleton loaders** on every list and metrics view, and **toasts** for outcomes.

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

### Production and maintenance

Build with npm run build, then run npm start with SMART_RIDE_ORIGIN (canonical HTTPS origin without trailing slash), SMART_RIDE_CERT (certificate chain file), SMART_RIDE_KEY (private key file outside this checkout). The port comes from the origin. SMART_RIDE_BIND defaults to 127.0.0.1. Use a valid certificate and direct TLS. Development and preview remain local HTTP only. Keep TLS files out of source control. Use one backend instance per database. Authentication limits are per process and use the direct peer address.

Collect stderr in your service manager. JSON events omit request payloads and identifiers. Alert-level events cover unexpected API errors and ten denials within a counting interval of one minute. Configure external notification delivery separately.

For reviewed ID photos, choose an approved retention period. For example, npm run documents:retention -- 90 previews the number eligible after 90 days. Only add --apply after checking the preview and backups. Pending cases, newer uploads and uncertain dates are excluded. Existing snapshots retain historical data until they expire. Browser application drafts are separate from server photos.

The Mac LaunchAgent com.smartride.restore-check runs the installed copy of scripts/check-restore.mjs at login and Sundays at 12:05 local time. Reinstall it when moving Macs. Check ~/Library/Application Support/SmartRideBackups/restore-check.json for verification time and snapshot. The independent restore uses a disposable key and never opens the live database.

### Login bursts

The npm server scripts use eight libuv threads. Up to eight scrypt operations run at once (roughly 1 GiB combined working memory at peak). The FIFO queue accepts 1,024 active and waiting requests combined and expires waiting requests after 90 seconds. A single normalized account may occupy at most six slots. Disconnected clients release waiting slots immediately. Allow for that wait in client timeouts. Per minute, each normalized account can attempt authentication six times. The 15 per direct IP and 25 global budgets cover outstanding checks, failed credentials and sign-ups. Validated sign-ins release their reservation. Limits are local to one process. Keep a single instance and provision enough RAM for the app and operating system in addition to hashing.
