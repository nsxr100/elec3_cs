# Haya Gmail API notification setup

Gmail API sends from an authorized Gmail mailbox without a custom domain. This setup does not change Supabase signup, confirmation, password-reset or email-change behavior. Only the sender authorizes Google access; tenants and landlords receive ordinary emails and do not connect their Google accounts.

The sender, cloud event triggers, durable delivery queue and reminder scheduling are implemented. Delivery defaults to disabled. Local demo mode does not send notifications.

## 1. Choose the sending account

Use a Gmail account intended for Haya notifications. Record its full address as GMAIL_SENDER. You must be able to sign in to it and grant sending permission. Do not share its Gmail password.

## 2. Google Cloud project

1. Open https://console.cloud.google.com/ and create/select a project named Haya Notifications.
2. In APIs & Services > Library, search for Gmail API and enable it.
3. Open Google Auth Platform (or OAuth consent screen). Set the application name to Haya Notifications, supply support/developer contact email, and use External audience for a personal Gmail account.
4. Add the sender's Gmail address as a test user while the OAuth app is in Testing.
5. Under Data Access, add only `https://www.googleapis.com/auth/gmail.send`. This allows sending, not reading or deleting inbox messages.
6. Under Clients, create an OAuth client with application type Desktop app, named Haya Local Authorization. This is used by the local helper to authorize the one sending mailbox; it is not tenant login.
7. Copy the client ID and client secret privately into the local cs_js/.env file:

```dotenv
NOTIFICATION_MAIL_MODE=disabled
GMAIL_CLIENT_ID=YOUR_CLIENT_ID.apps.googleusercontent.com
GMAIL_CLIENT_SECRET=YOUR_CLIENT_SECRET
GMAIL_REFRESH_TOKEN=
GMAIL_SENDER=YOUR_HAYA_ACCOUNT@gmail.com
```

The existing Resend key is not used by this Gmail transport. Leave unrelated authentication settings unchanged.

## 3. Authorize locally

Run in the cs_js folder:

```powershell
node scripts/authorize-gmail.js
```

The helper prints a Google authorization URL. Open it on the same computer, select the intended sender, review the sending permission and approve if correct. Google returns to a temporary 127.0.0.1 callback. The helper exchanges the code, saves GMAIL_REFRESH_TOKEN directly in .env, and exits. It never prints the token or sends an email.

Do not forward the authorization URL, downloaded client credentials, .env file or refresh token. If Google blocks the application or authorization, resolve the project/audience configuration instead of bypassing a browser security warning.

Testing-mode refresh tokens with Gmail scopes expire after seven days. Before unattended deployment, review Google's production publishing/verification requirements and configure the OAuth app accordingly, then reauthorize. Publishing does not remove Gmail sending quotas or guarantee a permanent token: authorization can still be revoked.

## 4. Render deployment, after the sender test

Copy the Gmail environment variables into Render's private environment settings. Keep keys and tokens out of Git and Vite/browser variables. APP_ORIGIN must be the deployed Haya HTTPS URL for notification links. Never deploy the local authorization callback as a public account-linking endpoint.

The prepared sender uses HTTPS Gmail API, not SMTP ports, and caches access tokens until shortly before expiry. It refreshes an unauthorized token once. Quota and delivery errors are surfaced without blindly resending potentially accepted messages.

## Implemented notifications

- Verified payment receipt, with TEST / sandbox labelling where applicable.
- New tenancy details.
- Upcoming and overdue rent reminders for unpaid balances.
- New inquiry or conversation reply notices containing a link rather than private message text.

Payment notices are queued by database payment inserts, including verified online settlements and landlord-recorded offline payments, never by a checkout return URL. Inquiry notices omit message text. Recipient addresses are read from current profiles; imported `.test`, `.local`, `.invalid` and `.example` addresses are skipped.

### Install and test

```powershell
node scripts/migrate-notifications.js
node scripts/test-gmail.js
node scripts/notification-status.js
```

The migration is repeatable and does not backfill history. The self-test sends ONE message only to GMAIL_SENDER. It does not enable tenant mail.

After the self-test succeeds, deploy the code and configure Render:

```dotenv
NOTIFICATION_MAIL_MODE=gmail
APP_ORIGIN=https://elec3-cs.onrender.com
```

Also copy the four GMAIL_* values privately to Render. Then enable capture for NEW events:

```powershell
node scripts/notification-status.js enable
```

Create a new inquiry/tenancy/payment using real test accounts to verify end-to-end delivery. No welcome, signup verification or password-change emails are added.

The backend checks the queue every 15 seconds while running. New charges schedule reminders three days before the due date (or immediately if nearer), and once at 9 AM Manila time the day after the due date. Paid balances and stale upcoming notices are skipped at delivery. Existing charges are not enrolled retroactively. Free Render sleeps can delay mail until the server wakes; this is not an always-on scheduler.

Database events and outbox inserts commit/roll back together. Unique event keys prevent repeated webhook settlements producing duplicate events. Concurrent workers claim rows with SKIP LOCKED. Ambiguous send failures and interrupted claims become `uncertain`, without automatic resend; inspect Gmail Sent and the private database outbox before manually retrying. This avoids blindly duplicating mail but does not promise exactly-once external delivery.

To pause new event capture, run `node scripts/notification-status.js disable` (the worker also pauses). Keep existing queued entries for review; change Render NOTIFICATION_MAIL_MODE to disabled to stop the worker entirely. Outbox tables and functions live in the backend-only haya_private schema with no anon/authenticated access. Do not expose them through the Data API.

## References

- https://developers.google.com/workspace/gmail/api/guides/sending
- https://developers.google.com/workspace/gmail/api/auth/scopes
- https://developers.google.com/identity/protocols/oauth2/native-app
- https://developers.google.com/identity/protocols/oauth2 (Testing refresh-token expiry)
