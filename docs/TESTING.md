# Repeatable verification

Run `npm test` and `npm run build`. Save output in docs/test-results.txt.

Covers listings, permissions, inquiries, rent balances, duplicate/overpay rejection, persistence, simulated checkout outcomes, pending reservations, idempotency, token/amount checks, mocked HitPay/network failures, cached/throttled campus lookup, native-fetch smoke test, PostgreSQL RLS and cloud settlement transactions.

Cloud checks remain pending: create users of each role, test isolation against live RLS, registration/email confirmation, session expiry/refresh, schema/migrations, seeded counts, and HitPay SANDBOX webhook delivery and provider-confirmed payment. Do not claim cloud verification from local mocks.
