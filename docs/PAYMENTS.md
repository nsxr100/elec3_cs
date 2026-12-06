# Test rent payments

## Local simulation (works now)

Run `npm run seed`, then `npm start`. Choose the local student or sign in with student01@example.test / StudyOnly!2026. Open My rent → Pay online (test) → Prepare test checkout. Simulate success, failure, cancellation or expiry. Each outcome is explicitly simulated; no payment request leaves the computer. Duplicate success cannot add another payment. A pending checkout blocks manual payments against its charge. Fail/cancel/expire releases the reservation. Receipts prefixed SIMULATED are not evidence of Xendit transactions.

## Xendit TEST configuration (requires your account; not verified live)

1. Create a dedicated Supabase test project. Apply `supabase/schema.sql` and `supabase/migrations/002-online-payments.sql`.
2. In a local ignored `.env`, set DATA_MODE=supabase, the Supabase public URL/key, DATABASE_URL (server only), XENDIT_TEST_KEY (must begin xnd_development_), XENDIT_WEBHOOK_TOKEN and APP_ORIGIN (HTTPS). Never use real payment details or a production key. The normal Supabase data adapter continues to use authenticated users and RLS; the PostgreSQL connection is restricted to the trusted backend settlement/seed modules.
3. Configure the provider's Payment Session webhooks to POST `APP_ORIGIN/api/webhooks/xendit`. Enable completed and expired events. A public HTTPS endpoint is required; deployment is deliberately deferred.
4. Sign in as a student with an unpaid charge and open Pay online (test). The backend reserves the charge, calculates the amount and creates an AUTOMATIC capture PAY session. Only Xendit staging/dev checkout URLs are accepted.
5. Complete a test checkout. The webhook validates x-callback-token using constant-time comparison, fetches the session from Xendit with the secret test credential, and matches reference, session ID, currency, amount and payment ID before recording a payment. Never trust a return URL. The status refresh endpoint uses the same authenticated confirmation path.
6. Reopen the charge's checkout after returning to the site and click Check payment status. Session-storage remembers its reference in that browser. A restart does not lose checkout records in Supabase.

## Transactions and failures

Cloud settlement locks the charge before the checkout, checks the remaining balance and inserts the unique provider payment reference and PAID transition in one database transaction. Manual record_payment uses the same charge lock and rejects a pending online checkout. Local simulation uses a serialized copy-on-write transaction and asynchronous atomic file replacement. Closed checkouts cannot later become paid through the local simulator.

Provider creation timeouts are ambiguous: the checkout remains CREATING, and a retry reuses it instead of blindly charging twice. Do not release an ambiguous reservation automatically. Inspect the Xendit test dashboard using its reference_id. If a provider session exists, reconcile provider_id and checkout_url as an administrator, then use refresh; if none exists, confirm absence before marking the reservation FAILED in the database. Creation failure does not mark rent paid. Failed checkout attempts on an active provider session may be retried on the provider page; final expiry/cancellation releases the reservation after confirmation.

## Verification status and defense evidence

Native tests exercise local outcomes, idempotency, rejected foreign charges, amount mismatch, token verification, mocked provider calls and SQL policies. Live provider checkout/webhook behavior is **not verified** without your account and public callback. Before defense, capture actual sandbox evidence: test pay button, hosted TEST checkout, provider-confirmed paid record/reference, and your API response. Current payment screenshots show LOCAL SIMULATION only.

Sources checked during implementation:
- [Create a Payment Session](https://docs.xendit.co/v1-api/apidocs/create-session)
- [Retrieve a session](https://docs.xendit.co/apidocs/get-session)
- [Session webhooks](https://docs.xendit.co/apidocs/webhook-notification-sent-defined-webhook-url-updates-payment-session)
- [Webhook authentication](https://docs.xendit.co/v1/docs/handling-webhooks)

This implementation uses Payment Sessions rather than the legacy Invoice API.

Seeded expired checkout rows are fictional sample records, not evidence of a provider session. Only provider-confirmed references from your own sandbox count as provider evidence.
