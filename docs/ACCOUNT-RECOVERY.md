# Profiles and password recovery

Both landlord and student accounts have My profile in the sidebar. Display-name edits update the account name and, in local mode, its tenancy/inquiry display names without changing IDs, ownership, charges or payments. Email and account role cannot be edited through this form.

Change password requires the current password and a new password of 10–256 characters. Local password changes revoke other sessions and outstanding reset links. Current session remains signed in. Forgot password is available in both local and Supabase login screens.

## Local accounts: real email with Resend

No email service was supplied. The integration is ready, but sending reset emails is disabled until configured. The public screen says email recovery is not configured rather than exposing a reset token or permitting a reset based on email alone.

1. Create a Resend account and verify a sender domain. Obtain an API key with sending permission. The default trial sender may send only to your account's authorized recipient; it is not a general-purpose sender for all tenants.
2. Add these values to the ignored .env file, not .env.example:

```dotenv
RESET_MAIL_MODE=disabled
RESEND_API_KEY=YOUR_PRIVATE_RESEND_KEY
MAIL_FROM=Haya <accounts@YOUR-VERIFIED-DOMAIN>
APP_ORIGIN=https://YOUR-CURRENT-NGROK-HOST
```

With a Resend key and sender configured, email is enabled. RESET_MAIL_MODE=file is a separate explicit development-only override. No real email will be sent in file mode. Never commit your key or reset messages.

3. Restart cs_js. Submit Forgot password with a real registered account email you control. Open the emailed link, choose and confirm a new password, then sign in again. Old passwords and old sessions must fail. Keep the app/tunnel running and update APP_ORIGIN if the tunnel changes.

Official API: https://resend.com/docs/api-reference/emails/send-email

## Optional local developer preview

For an offline demonstration only, explicitly set RESET_MAIL_MODE=file in .env. After restart, requested reset messages are written to data/password-reset-outbox.jsonl on this computer. An administrator may inspect that private file and open the generated link locally. It is ignored by Git, is never served by the app and is never returned through an API. It does not send an email. Do not use file mode for public account recovery. Delete expired development messages when finished.

## Reset protections

Links expire after 15 minutes, are single-use, and are invalidated by another reset request or password change. Only SHA-256 token digests are stored with the account record. Reset consumes the token inside the same transaction that changes the scrypt password hash. Changing or resetting a password invalidates other local sessions using an account version. Unknown emails receive the same generic successful response as known emails. Requests are rate-limited; raw reset links are not logged or returned publicly. Existing login sessions before this update begin at version zero and are revoked by the next password change/reset.

## Supabase mode

Apply migrations/004-profile-display-name.sql after the existing migrations for name editing (only UPDATE(name), with ownership policy). Forgot password uses Supabase Auth's recovery email and recovery event; allow the app's /reset-password redirect URL in Supabase Auth URL configuration and configure email delivery there. Supabase Auth handles recovery-token validation and expiry. Local 15-minute expiry applies to local mode only. Cloud profile policies and real email delivery have not been verified against a live project.

No email account or provider credentials were created by this change. The native tests use a captured fake mailer and isolated account records. The UI demo and local reset workflow can be tested without touching actual users or rent/payment history.

## Profile phone and public landlord contact

Migration 009 adds private profile phone numbers (optional, 7–15 digits with an optional leading +) and public landlord_name/landlord_phone on listings. The profile form explains that landlord contact details are publicly displayed. Student phone numbers remain private. Database triggers derive listing contacts from the owner profile, prevent forged contact values, backfill owner names, and synchronize existing listings after profile changes. Local mode derives the same public contact fields when listing records are read. Phone ownership is not verified by SMS. Migration 009 was applied to the HAYA cloud project; landlords must supply their real phone in My profile.
