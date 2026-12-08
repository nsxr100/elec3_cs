# Connect your Supabase project

You can use the complete local demo before doing any of these steps.

1. Create a new project in your own Supabase account. Keep the database password private.
2. In that project's SQL Editor, run the entire `supabase/schema.sql` file once. This creates
   seven tables, the signup trigger, RLS policies, the limited student lookup and the
   transactional payment function. Use a fresh project; this is an initial schema, not an
   idempotent migration for a pre-existing database.
   Then apply `supabase/migrations/002-online-payments.sql` for checkout records and locking,
   followed by `supabase/migrations/003-hitpay-sandbox.sql` for the HitPay provider.
3. In the project connection/API settings, find its project URL and **publishable** key
   (or legacy **anon** key). The app rejects service-role/secret keys.
4. From this app's folder, copy the example config:

   ```powershell
   Copy-Item .env.example .env
   ```

5. Edit `.env` on your computer:

   ```dotenv
   DATA_MODE=supabase
   PORT=3001
   HOST=127.0.0.1
   SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_OR_ANON_KEY
   TRUST_PROXY=0
   ```

6. In Supabase Auth's URL configuration, use `http://127.0.0.1:5173` as the development
   Site URL and allow `http://127.0.0.1:5173/**`. If testing `npm start`, also allow
   `http://127.0.0.1:3001/**`. Keep the hostname consistent; localhost and 127.0.0.1
   are different origins. Adjust these values for your eventual production URL.
7. Restart `npm run dev`; `.env` changes require restarting the backend. Click Sign in,
   then Create an account. Make a real **landlord** account and a separate **student**
   account. Confirm each email if your project requires email confirmation. Return to
   the app and sign in; existing email/password credentials use Supabase Auth.
8. As landlord, add a home through **My listings**. Or open `supabase/seed.sql`, replace
   `REPLACE_WITH_LANDLORD_EMAIL` with the email of the landlord account you just created,
   and execute it in the SQL Editor to add six fictional listings. The seed does not
   create Auth users or rent records, and it retains existing sample IDs.
9. As student, browse, save a home and send an inquiry. Sign out and sign in as the landlord
   to reply. For a tenancy, enter the student's exact registered email address.
10. Add a tenancy, create a monthly charge within its dates, and record a payment received.
    Sign in as the student and confirm only their own rent and inquiries are visible.

## How access works

The frontend authenticates through Supabase Auth. Each Express request validates the access
token using `getUser(token)`, then queries the database using that user's token and the
publishable key. No service-role bypass is used. RLS also applies to direct API calls.

- Visitors: read public listings only.
- Students: own profile, favorites, inquiries, tenancy, charges and payments.
- Landlords: their listings and inquiries/tenancies linked to those listings. Student lookup
  is limited to a supplied exact email rather than exposing a whole student directory.
- Signup creates a profile using a database trigger. Normal users cannot change their
  profile role through the database API. Choosing a landlord role at signup is intentional
  for this case study; there is no identity-verification or staff-approval service.
- Payment writes go through `record_payment`, which checks the landlord, locks the charge,
  validates the payment and prevents overpayment. Authenticated users cannot insert or
  update the payments table directly.

## Troubleshooting

- **No listings:** cloud mode starts empty; add one or run the optional listing seed.
- **Profile missing:** ensure schema.sql ran before creating the account. If you created
  Auth users first, add their missing profiles carefully in SQL or recreate test accounts
  through signup in a fresh test project.
- **Database/permission error:** confirm the entire schema was applied, including grants
  and policies. The backend intentionally does not expose raw database errors to users.
- **Email not confirmed:** finish the confirmation email flow before signing in.
- **Tenant not found:** the email must belong to an existing student account.
- **localhost conflicts:** use the exact 127.0.0.1 address and allowed redirect URL above.

For the full presentation dataset, use `npm run seed:cloud` on a dedicated test project.
That standalone administrative script requires SUPABASE_SEED_SECRET, DATABASE_URL and
SEED_CONFIRM=DEDICATED_TEST_PROJECT. The web application's normal database adapter never
uses the admin seed key. See README for counts and docs/PAYMENTS.md for the server-only
PostgreSQL connection used to confirm HitPay sandbox payments.

Keep `.env` out of Git. The publishable key is designed for clients and is sent by the
configuration endpoint; database security comes from Auth, grants, policies and validation.

## Realtime updates

After migrations 002 through 005, run `supabase/migrations/006-realtime.sql` in SQL Editor. It adds listings, profiles, favorites, inquiries, leases, charges and payments to the supabase_realtime publication without changing RLS. No manual table toggles are needed after this migration.

In Supabase mode, changes invalidate the view and reload authorized API data. Subscriptions are recreated on sign-in/out, reconnects reconcile missed changes, and visible tabs also reconcile every minute and on focus. Private DELETE events are not subscribed to because they cannot be filtered through RLS; favorite removals from another tab reconcile on focus or within a minute. Local demo mode has no Supabase live updates.

Verify with landlord and student accounts in separate browsers: send an inquiry, reply, edit listing availability and record a payment. The other authorized view should update without reloading; unrelated users must not see private records. A live-project test is still required after applying migration 006.
