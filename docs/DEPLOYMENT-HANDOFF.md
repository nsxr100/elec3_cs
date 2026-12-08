# Render Free + Supabase

Use render.yaml as a Blueprint, or a Node Web Service: build `npm ci --include=dev && npm run build`, start `npm run start:render`, Free plan, health path `/api/health`. Deploy the branch containing these changes. Render supplies PORT.

On a NEW Supabase project run supabase/schema.sql, then migrations 002 through 005 in numeric order. On an existing project apply only unapplied migrations.

Render environment variables (enter secrets privately):
- HOST=0.0.0.0
- DATA_MODE=supabase
- TRUST_PROXY=1
- PAYMENT_MODE=xendit-test
- SUPABASE_URL: project URL
- SUPABASE_PUBLISHABLE_KEY: publishable key, never service-role
- DATABASE_URL: Supabase IPv4-compatible transaction pooler URI including database password, server only
- APP_ORIGIN: actual https://SERVICE.onrender.com origin, no trailing slash
- XENDIT_TEST_KEY: development secret key
- XENDIT_WEBHOOK_TOKEN: webhook verification token

Keep TLS verification enabled. If the connection requires the project's CA certificate, upload it as a Render secret file and set PGSSLROOTCERT to its absolute path. Never disable certificate verification.

In Supabase Authentication URL Configuration set Site URL to the Render origin and allow https://SERVICE.onrender.com/reset-password. Configure Supabase Auth SMTP for public recovery emails; its built-in email sender has recipient/rate restrictions. No email provider is configured yet. Local Resend variables do not configure Supabase Auth email.

Local accounts and payment records in data/demo.json do not transfer automatically. Keep this private backup. Register cloud accounts with real emails. Do not publish sample credentials or run bulk test-user seeds on a real project. Landlords can create listings after signing in.

Set Xendit Payment Session Completed and Payment Session Expired webhook URLs to https://SERVICE.onrender.com/api/webhooks/xendit. Test both, then complete a Xendit test checkout and confirm the charge is paid exactly once in both roles. A sample webhook returning 200 alone does not prove settlement.

Verify registration, confirmation email, sign in/out, both roles' profile updates, password recovery, listing photos, inquiry/reply and rent isolation on the live URL. Free Render sleeps when idle and has an ephemeral filesystem; business data belongs in Supabase. Keep payment test mode until a separately authorized live launch.

## Realtime updates

After migrations 002 through 005, run `supabase/migrations/006-realtime.sql` in SQL Editor. It adds listings, profiles, favorites, inquiries, leases, charges and payments to the supabase_realtime publication without changing RLS. No manual table toggles are needed after this migration.

In Supabase mode, changes invalidate the view and reload authorized API data. Subscriptions are recreated on sign-in/out, reconnects reconcile missed changes, and visible tabs also reconcile every minute and on focus. Private DELETE events are not subscribed to because they cannot be filtered through RLS; favorite removals from another tab reconcile on focus or within a minute. Local demo mode has no Supabase live updates.

Verify with landlord and student accounts in separate browsers: send an inquiry, reply, edit listing availability and record a payment. The other authorized view should update without reloading; unrelated users must not see private records. A live-project test is still required after applying migration 006.

## Listing uploads and address distance

Migration 008 creates the public listing-photos bucket with 4 MB JPEG/PNG/WebP limits, landlord-only uploads under each authenticated owner folder, and listing image ownership checks. It adds the saved campus name. Migration 008 was applied to the HAYA project on December 8, 2026. The live Storage upload/read/cleanup smoke check passed. Never store uploaded photos on Render ephemeral disk; demo uploads stay in ignored data/listing-photos. The UI saves an approximate driving distance after the completed address/city/campus field loses focus, with a recalculate button and manual correction if lookup fails. No keystroke autocomplete or city-center fallback is used for draft estimates. Changes during lookup invalidate stale responses.

Deploy the updated frontend, server/listing-photos.js, server/app.js and supporting files together. Existing listings and photos remain valid. Uploads are public listing media; do not upload private documents. Cancelled forms may leave an unused uploaded photo in the owner folder.
