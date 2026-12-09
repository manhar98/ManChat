# ManChat — integrated source + E2EE Step 1 readiness

Based on ManChat(2).zip. Extract to a new folder; keep your original project and database backup. This ZIP contains source, assets, tests and configuration examples. It intentionally excludes node_modules, dist, .env and installer backups. Do not overwrite your existing .env or delete your MongoDB data. Never commit credentials.

## Installation (Windows VS Code terminals)
1. Use your existing compatible Node.js version (the original project uses Node 24). Open the extracted ManChat folder.
2. Copy your own server/.env into the new server folder privately, or populate server/.env.example as .env. Rotate exposed credentials if the old archive has been shared. Keep Mongo URI/database name consistent with your existing data. JWT_SECRET changes require signing in again.
3. From server: `npm install` (not npm ci on first install: web-push was missing and the npm registry was unreachable during packaging, so package-lock.json still needs npm install to update it). Then `npm test` and `npm run dev`.
4. Push configuration: if you already have VAPID keys, retain them. Otherwise run `node scripts/generateVapidKeys.js` in server; privately copy its output into .env, set VAPID_SUBJECT to your email, restart backend. Never share the generated private key. Changing VAPID keys requires resubscribing. Use `node scripts/checkPushReadiness.js` to check readiness; do not apply index changes without a database backup.
5. In another terminal from client: `npm install`, `npm test`, `npm run build`, `npm run dev`. Use http://localhost:5173. The client .env is optional for local defaults; VITE_API_URL is public configuration, not a place for secrets.
6. For PWA production checks stop dev frontend, run `npm run preview -- --port 5173 --strictPort` after build; update service worker in Chrome Application panel and reload once active. Keep backend running. HTTPS needed when deployed.

## Integrated fixes
- Reapplied existing header bell, install app, layout, offline, safe caching, update, theme and voice/video/missed notification installers to uploaded sources. Existing scripts and assets preserved. Do not rerun old patch installers against this integrated version.
- Mounted /api/push; declared missing web-push dependency. Push still requires valid VAPID configuration and provider delivery.
- Fixed auth pages' hard-coded API endpoints to use VITE_API_URL; aligned offline cache version and old regression fixtures.
- Added one-use OTP verification grant (random token, hash in MongoDB, atomic consumption, scoped to phone/purpose). Old phone-only verified OTP documents cannot authorize register/reset. If an operation fails after consuming the token, request a fresh OTP. Development OTP remains terminal-based; production send endpoint explicitly fails until a real SMS provider is integrated. Do not expose this development server publicly. Production rate limits, SMS delivery, session revocation and full authentication review remain necessary.
- Added E2EE Step 1 local diagnostic key and UI (bell menu > Encryption setup > Check device security setup). Web Crypto ECDSA P-256 nonextractable private key stored in account-scoped IndexedDB; random local challenge verifies key operation. This is a readiness test, not a messaging identity or key agreement protocol. No key is sent to server and no existing message is encrypted. Clearing browser storage removes the diagnostic key. Same-origin malicious scripts could still invoke Web Crypto; nonextractability does not defeat XSS.

## E2EE architecture decisions
Before implementing actual encrypted messages, select a maintained, independently reviewed messaging protocol implementation with browser support and compatible licensing. Do not use the diagnostic ECDSA key as a message encryption key. Plan authenticated device identities and key exchange, verification/key-change alerts, forward secrecy, replay handling, device revocation, encrypted media, group membership rekeying and explicit migration from plaintext. Never silently downgrade to plaintext. Server will still observe metadata; existing server-side search, previews, forwarding, notifications, backups and moderation will require design changes. Do not label the app end-to-end encrypted before implementation and independent review.

## Verification
- Frontend 266/266 automated tests passed, including 6 new cryptographic readiness tests using Node Web Crypto and fake store (real IndexedDB still needs browser testing).
- Backend 164/164 tests passed using archived JS dependencies and mock DB/services, including 3 new OTP grant tests. No live database or real push transport used.
- Frontend production build attempted but blocked: archived Rolldown native binary is Windows-only and registry unavailable in this Linux environment. Install dependencies and build locally. Browser, real MongoDB, SMS, notifications, calls and actual IndexedDB tests remain pending. No production security certification.
