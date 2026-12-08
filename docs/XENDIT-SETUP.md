# Xendit test setup with local data

Xendit is available again alongside HitPay. Choose PAYMENT_MODE=xendit-test. HitPay records and credentials are preserved, not converted. No production keys or checkout hosts are accepted.

In the ignored .env file (never .env.example), set:

```dotenv
DATA_MODE=demo
PAYMENT_MODE=xendit-test
XENDIT_TEST_KEY=YOUR_xnd_development_KEY
XENDIT_WEBHOOK_TOKEN=YOUR_XENDIT_CALLBACK_VERIFICATION_TOKEN
APP_ORIGIN=https://YOUR-NGROK-FORWARDING-HOST
```

Local data works without Supabase. Keep the app and ngrok running. In Xendit TEST dashboard Settings → Webhooks, configure Payment Session Completed and Expired to:

```text
https://YOUR-NGROK-FORWARDING-HOST/api/webhooks/xendit
```

Copy Xendit's callback verification token into XENDIT_WEBHOOK_TOKEN; it is different from HitPay's salt. Restart only the Node app after changing .env. Open the app through the HTTPS origin, sign in as student, use an unpaid charge, and open Xendit test checkout. Confirm only with provider test data. A browser return URL cannot mark paid; webhook/refresh retrieves authoritative status and validates exact PHP amount, reference, session and payment ID. Duplicate callbacks create one receipt.

If the charge has a pending HitPay attempt, it remains reserved. Reconcile it in HitPay before using that charge with Xendit, or use another legitimate unpaid charge. Never delete a pending attempt merely to bypass the reservation. Ambiguous Xendit creation requires dashboard reconciliation before retrying; the app does not blindly recreate sessions.

The PostgreSQL adapter also supports this provider after schema.sql and migrations 002/003. Backend DATABASE_URL is only needed when DATA_MODE=supabase. Local records are not automatically migrated.

Account credentials and real Xendit checkout/webhook verification remain pending. Native tests use fake provider responses; no live money is involved.

Official references:
- https://docs.xendit.co/apidocs/create-session
- https://docs.xendit.co/apidocs/get-session
- https://docs.xendit.co/v1/docs/handling-webhooks
