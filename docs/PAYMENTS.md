# HitPay sandbox setup — December 8, 2026

The provider was switched from Xendit to HitPay. No production API endpoint is implemented. No real sandbox checkout has been verified yet: automated provider calls are mocked and local simulator receipts are not HitPay evidence.

## Local simulation

Leave DATA_MODE=demo and PAYMENT_MODE=simulated. Start the app, sign in with a sample student, open My rent → Pay online (test) → Prepare test checkout. Success/failure/cancel/expiry buttons are explicitly simulated. No provider requests or real money are involved. Repeated success records one receipt; pending checkout blocks manual payments.

## 1. Sandbox account

Register at https://dashboard.sandbox.hit-pay.com/register and verify your email. This is separate from production. Follow the official sandbox guide's test-account instructions (currently Singapore test business, no business approval). Enable an available sandbox method in Settings → Payment Methods and generate a sandbox API key in Settings → API Keys / Developers.

**PHP/GCash limitation:** This rent app uses PHP and refuses a different currency. HitPay's generic sandbox guide lists Singapore-oriented methods and does not promise sandbox GCash or PHP for every account. If your account rejects PHP, ask HitPay about a Philippines/PHP test configuration. Do not treat an SGD payment as PHP. Simulation remains available while this is unresolved. GCash sandbox support is not claimed.

## 2. Use local data — no Supabase required

Start a configured HTTPS tunnel to the running app: `ngrok http 3001`. Retain its HTTPS origin. A tunnel temporarily exposes the local demo; use fictional data and stop it after testing.

Edit the ignored file `F:\Desktop\activities\cs_js\.env`:

```dotenv
DATA_MODE=demo
PAYMENT_MODE=hitpay-sandbox
HOST=127.0.0.1
PORT=3001
HITPAY_API_KEY=YOUR_SANDBOX_API_KEY
HITPAY_WEBHOOK_SALT=YOUR_EVENT_ENDPOINT_SALT
APP_ORIGIN=https://YOUR-TUNNEL-HOST
```

Copy the key from the sandbox dashboard, never production. The server always uses api.sandbox.hit-pay.com and only accepts checkout links on securecheckout.sandbox.hit-pay.com or checkout.sandbox.hit-pay.com. No production URL override is provided. Keep secrets out of chat, frontend code and Git.

## 3. Register the modern event webhook

In the sandbox Developers → Webhooks / Webhook Endpoints, register:

```text
https://YOUR-TUNNEL-HOST/api/webhooks/hitpay
```

Subscribe to payment_request.completed and payment_request.failed. Copy **that event endpoint's salt** into HITPAY_WEBHOOK_SALT, not the legacy API-key salt. The handler authenticates Hitpay-Signature using HMAC-SHA256 over the original JSON bytes. It then retrieves the authoritative request from HitPay. Webhook amounts and browser return URLs cannot mark rent paid.

This uses dashboard event webhooks, not the legacy per-payment form-encoded callback. Do not point the legacy callback at this endpoint.

Restart `npm.cmd start`. Open the app through the HTTPS tunnel URL, sign in there, and keep that origin through checkout. APP_ORIGIN must match. If the tunnel address changes, update .env and the dashboard endpoint, then restart.

## 4. Verify a sandbox payment

Choose a student with an unpaid charge. My rent → Pay online (test) → Prepare test checkout → Open HitPay sandbox checkout. Follow provider sandbox instructions and use only test data. The server sends the outstanding PHP balance and disables repeated payments. The app does not enable provider email/SMS receipts.

A confirmed request creates one payment labelled HitPay sandbox and updates the balance. Check payment status provides authenticated refresh if a webhook is delayed. The HITPAY-SANDBOX-prefixed receipt identifies the completed provider request; it is not a claimed GCash transaction ID. Refresh the landlord page to see the updated balance.

Capture real evidence only after it exists: pay button, hosted checkout, provider confirmation, paid record and verified API result. Historical screenshots may show previous labels and are not current HitPay evidence.

## Optional Supabase

Apply schema.sql, migrations/002-online-payments.sql and migrations/003-hitpay-sandbox.sql in order. Set DATA_MODE=supabase, PAYMENT_MODE=hitpay-sandbox and the usual Supabase URL/publishable key and backend DATABASE_URL. Migration 003 preserves historical Xendit rows instead of relabelling them. Local records do not automatically migrate. No cloud changes have been performed.

## Failure handling and mode changes

Ambiguous creation failures stay CREATING to prevent duplicate payment. Reconcile the provider request using its reference before releasing a reservation or trying another payment. Failed/expired/canceled requests create no receipt; closed attempts cannot settle later without reconciliation. Local writes are serialized and PostgreSQL settlement locks the charge before checkout. Both prevent duplicate receipts and overpayment.

Before switching modes, finish or expire pending simulation attempts using the simulator. Historical Xendit attempts require separate reconciliation and cannot be refreshed as HitPay. Never relabel old receipts or provider IDs.

## Official references

- https://docs.hitpayapp.com/apis/guide/sandbox
- https://docs.hitpayapp.com/apis/payment-request/create-request
- https://docs.hitpayapp.com/apis/payment-request/get-payment-status
- https://docs.hitpayapp.com/apis/guide/events

## Amount-format recovery fix

HitPay may return grouped amounts such as 3,500.00. The adapter validates the grouping and parses exact cents. A pending creation without a stored provider ID can now be recovered read-only by its unique reference; it never creates a second request. This was checked against the existing pending sandbox request. Completed payment and webhook evidence are still pending. Current native suite: 28 passing tests.
