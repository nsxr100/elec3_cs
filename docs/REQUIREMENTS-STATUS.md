# Requirements completion status

## Implemented and checked locally

- Core CS-10 features, role boundaries and persistent local data.
- Local hashed-password registration and sign-in, plus quick study identities.
- Native tests: **21 passing**. Actual output: docs/test-results.txt.
- Repeatable local presentation seed: 20 users per role; 20+ rows per main business table/collection. Actual counts: docs/seed-output.txt. Runtime data is ignored by Git.
- Relevant external API, timeout/failure handling, cache and mocked test paths.
- Architecture and Compare pages, desktop/phone screenshots, light/dark architecture, newly generated baseline and actual contract results.
- Required ordered README, API table, sample credentials, environment example, schema/migrations, seed tools, REST-client collection and presentation outline/HTML slides.
- Separate local Git repository and requirements-completion branch; public repository: https://github.com/nsxr100/haya-cs10-elec3.
- Campus geocoding, driving distance and attributed endpoint map; city fallback is labelled.
- Explicit local payment success/failure/cancel/expiry simulation and idempotent receipt.
- HitPay SANDBOX Payment Session adapter, authenticated callback/server retrieval, PostgreSQL charge locks, pending reservation and manual-payment exclusion.

## Prepared but cannot be verified without your accounts

- Supabase project setup, admin cloud seeding and live Auth/RLS behavior.
- HitPay SANDBOX checkout creation, hosted checkout, public webhook delivery and genuine provider evidence. Local simulation is not provider evidence.

## Deliberately left to the group

- Deployment/live URL, as requested.
- Supply James and Carl's GitHub usernames and confirm Adam's account, invite collaborators, assign actual work and arrange a real peer review of the PR.
- Each member's personal substantive commits/feature branch/PR. Existing agent-assisted commits do not fulfill all members' individual contribution scores.
- Rehearse the live demonstration and defense; suggested speaking parts are not claims of code authorship.
