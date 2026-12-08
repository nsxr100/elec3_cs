# Haya — Boarding House Finder & Rent Tracker

## 1. Project and live URL

Haya — Boarding House Finder & Rent Tracker

ELEC 3 · CS-10 · IV-BSIT C. **Live URL: not deployed (intentionally deferred).**

Repository: https://github.com/nsxr100/haya-cs10-elec3 · Implementation branch: `requirements-completion`. [Review PR](https://github.com/nsxr100/haya-cs10-elec3/pull/1) is open for genuine teammate review before merge. Local implementation and tests are ready for review; cloud credentials and real provider verification are pending.

## 2. Problem, objectives and users

Students need searchable boarding-house information and private communication with landlords. Landlords need traceable rent schedules, balances and overdue records. Objectives: search homes, manage inquiries and tenancies, and record/reconcile rent payments.

## 3. Features and screenshots

Listings and filters; saved homes; private inquiries/replies; tenancies/charges/partial payments/overdue tracking; CSV report; local study accounts; campus route lookup; local payment simulation and HitPay SANDBOX adapter.

![Desktop](docs/evidence/after-desktop.png)

![Phone](docs/evidence/after-mobile.png)

![Live campus lookup](docs/evidence/campus-route-desktop.png)

![Local simulated payment](docs/evidence/payment-desktop.png)

Payment screenshots show simulation, not a provider transaction.

## 4. Tech stack and installed modules

Node.js 22.12+, ESM, Express, React/Vite, Supabase PostgreSQL/Auth, Leaflet; node:test/node:assert, Supertest and PGlite. React, Supabase and the lazy-loaded map use separate production bundles.

Runtime dependencies:
```json
{
  "@fontsource-variable/dm-sans": "^5.3.0",
  "@fontsource-variable/manrope": "^5.3.0",
  "@supabase/supabase-js": "^2.0.0",
  "dotenv": "^17.0.0",
  "express": "^5.0.0",
  "express-rate-limit": "^8.0.0",
  "express-session": "^1.18.0",
  "helmet": "^8.0.0",
  "leaflet": "^1.9.4",
  "lucide-react": "^0.468.0",
  "pg": "^8.23.1",
  "react": "^19.0.0",
  "react-dom": "^19.0.0",
  "zod": "^4.0.0"
}
```
Hosting: not configured.

## 5. System architecture

Open [/architecture](/architecture) when running, or [docs/architecture.html](docs/architecture.html). Includes statuses, connected layers, deployment flow and two runtime flows; light/dark and phone layouts.

```mermaid
flowchart TD
 U[Authenticated users] --> F[Browser interface]
 F --> B[Validated backend]
 B --> D[(Local store or Supabase)]
 B --> E[External API]
 L[Local changes] --> G[Git and reviewed PRs]
 G --> H[Future hosting - not deployed]
```


## 6. Course topics map

| Required topic | File / function evidence |
|---|---|
| Fundamentals, operators, conditions, loops, arrays, objects | server/app.js: chargeSummary; server/seed.js: seed |
| Parameters, return values, methods and arrow functions | server/app.js: chargeSummary/createApp; server/geography.js: route |
| Callbacks and Node callback API | server/app.js: audit middleware fs.appendFile callback; response finish listener |
| Sync vs async / blocking vs non-blocking | chargeSummary is synchronous; store.transaction/persist uses fs/promises; only startup reads are synchronous |
| Promises .then/.catch/.finally and async/await | src/App.jsx: initialize effect/perform; src/Extras.jsx: map loader; server/store.js: transaction |
| throw, try/catch/finally and async errors | server/payments.js: PostgresPaymentLedger.transaction; server/app.js: error middleware |
| ES Modules / CommonJS awareness | package.json type=module; imports/exports throughout. CommonJS uses require/module.exports; not mixed into this ESM app. |
| npm dependencies, devDependencies and scripts | package.json: prestart/start/dev/test/seed/build |
| Built-in fs/path/events/crypto | server/app.js audit; server/store.js persistence; server/accounts.js scrypt; server/index.js error event |
| HTTP methods, REST and JSON | server/app.js and server/payments.js: /api resources |
| Built-in/custom/third-party/error middleware | express.json; auth/landlord/audit; helmet/rateLimit/session; final JSON error handler |
| Git and GitHub collaboration | docs/GITHUB.md; actual feature branch history must be produced by each member |


## 7. REST API

Local study sign-in uses HttpOnly SameSite=Strict cookies. Supabase mode uses Authorization: Bearer access_token. Errors use {"message":"message"}. Provider webhooks require their verification token, not a user session.

| Method | Path | Required role | Request | Example response shape | Description |
|---|---|---|---|---|---|
| GET | /api/config | Public | — | {mode:"demo",today:"2026-12-06"} | Public runtime configuration; no secret keys |
| GET | /api/health | Public | — | {status:"ok",mode:"demo"} | Health |
| GET | /api/me | Authenticated or anonymous | — | {id,name,role} or null | Current profile |
| POST | /api/auth/demo | Local only | {role:"student" / "landlord"} | {success:true} | Choose fictional demo identity |
| POST | /api/auth/register | Local only | {name,email,password,role} | {id,name,email,role} | Register hashed-password study account |
| POST | /api/auth/login | Local only | {email,password} | {id,name,email,role} | Study-account sign-in |
| POST | /api/auth/logout | Local only | {} | {success:true} | Sign out |
| GET | /api/listings | Public | Query: q, city, type, max, amenity, available, sort | [{id,title,price,...}] | Search listings |
| POST | /api/listings | Landlord | Complete listing: title,city,address,price,room_type,capacity,available,bathrooms,distance,amenities,description,rules,image | {id,...listing} | Create listing |
| PUT | /api/listings/:id | Owning landlord | Complete listing fields | {id,...listing} | Update listing |
| DELETE | /api/listings/:id | Owning landlord | — | {success:true} | Delete unlinked listing; 409 if referenced |
| GET | /api/listings/:id/campus-route | Public | Query: campus | {origin,destination,kilometers,minutes,map,attribution} | Cached geocoding and road distance |
| GET | /api/favorites | Authenticated | — | [{id,listing_id,user_id}] | Own saved homes |
| POST | /api/favorites | Authenticated | {listing_id} | {saved:true / false} | Toggle saved home |
| GET | /api/inquiries | Authenticated | — | [{id,message,reply,...}] | Own authorized messages |
| POST | /api/inquiries | Student | {listing_id,message} | {id,...inquiry} | Send message |
| PUT | /api/inquiries/:id | Owning landlord | {reply} | {id,reply,status:"Replied",...} | Reply |
| GET | /api/rent | Authenticated | — | {leases:[],charges:[],payments:[]} | Scoped balances and history |
| POST | /api/leases | Landlord | {listing_id,tenant_name,tenant_email,room,monthly_rent,due_day,start_date,end_date} | {id,...lease} | Create tenancy for registered student |
| POST | /api/charges | Landlord | {lease_id,month:"2026-11"} | {id,amount,due_date,...} | Create monthly rent |
| POST | /api/payments | Landlord | {charge_id,amount,paid_on,method,reference} | {id,...payment} | Record received payment; blocked during pending checkout |
| POST | /api/checkouts | Student | {charge_id} | {id,amount,status,provider,checkout_url,...} | Reserve server-calculated balance; create/reuse test checkout |
| GET | /api/checkouts/:id | Owning student | — | {id,status,payment_reference,...} | Read attempt |
| POST | /api/checkouts/:id/refresh | Owning student | {} | {id,status,...} | Fetch authoritative provider session |
| POST | /api/checkouts/:id/simulate | Local owning student | {outcome:"COMPLETED" / "FAILED" / "CANCELED" / "EXPIRED"} | {id,status,...} | Explicit local simulation only |
| POST | /api/webhooks/hitpay | Verified provider | Event webhook; Hitpay-Signature (raw-body HMAC) header | {received:true} | Fetch/verify provider session and settle once |
| POST | /api/demo/reset | Local landlord | {} | {success:true} | Reset local demo; not used in production |

Statuses: 200 read/update, 201 create, 204 archive (Python), 400 invalid, 401 unauthenticated, 403 forbidden, 404 absent, 409 conflict, 413 oversized, 429 rate limit (where enforced), 500 unexpected and 503 unavailable integration.


## 8. External APIs and payments

[Nominatim](https://operations.osmfoundation.org/policies/nominatim/): geocoding public listing/campus locations only when requested, identifying repository URL by default; override with your contact, no autocomplete or bulk lookups, serialized <=1 request/second and 24-hour cache. [OSRM](https://project-osrm.org/docs/v5.24.0/api/): approximate driving distance; [OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/): attributed map tiles, no offline download or prefetch. Demo public services have no availability guarantee; failures are shown without affecting rent data. [HitPay sandbox Payment Requests](https://docs.hitpayapp.com/apis/payment-request/create-request): test-only credentials needed; raw-body HMAC event verification plus server retrieval. [Payment setup and failure handling](docs/PAYMENTS.md).

## 9. Installation and local run

```powershell
npm.cmd install
npm.cmd test
npm.cmd run seed
npm.cmd start
```
Open http://127.0.0.1:3001. `npm start` runs prestart (install including build dependencies, then production build) automatically. `npm.cmd run dev` launches the watch backend on 3001 and Vite on 5173. Use npm.cmd in PowerShell if npm.ps1 is blocked. Node.js 22.12+ is required. PORT is read from the environment. Copy .env.example to .env when configuring optional services; local demo needs no credentials.


## 10. Environment variables

| Variable | Default / purpose |
|---|---|
| DATA_MODE | demo |
| PORT | 3001 |
| HOST | 127.0.0.1 |
| SUPABASE_URL | Blank; supply locally only when using that service |
| SUPABASE_PUBLISHABLE_KEY | Blank; supply locally only when using that service |
| TRUST_PROXY | 0 |
| GEOCODING_CONTACT | https://github.com/nsxr100/haya-cs10-elec3 (override with your real contact) |
| GEOCODING_URL | https://nominatim.openstreetmap.org |
| PAYMENT_MODE | simulated locally, or hitpay-sandbox for real sandbox checkout |
| HITPAY_API_KEY | Blank; supply locally only when using that service |
| HITPAY_WEBHOOK_SALT | Blank; supply locally only when using that service |
| APP_ORIGIN | Blank; supply locally only when using that service |
| DATABASE_URL | Blank; supply locally only when using that service |
| PGSSLROOTCERT | Blank; supply locally only when using that service |
| SUPABASE_SEED_SECRET | Blank; supply locally only when using that service |
| SEED_CONFIRM | Blank; supply locally only when using that service |

Never commit a filled .env, database connection URL or seed/admin credential. The optional SUPABASE_SEED_SECRET is used only by the standalone dedicated-test-project seeder, never by the web app. Normal authenticated Supabase access uses the publishable key and RLS.

## 11. Database and sample data

```mermaid
erDiagram
 PROFILES ||--o{ LISTINGS : owns
 LISTINGS ||--o{ LEASES : houses
 PROFILES ||--o{ LEASES : rents
 LEASES ||--o{ CHARGES : bills
 CHARGES ||--o{ PAYMENTS : receives
 CHARGES ||--o{ CHECKOUTS : reserves
 LISTINGS ||--o{ INQUIRIES : receives
 PROFILES ||--o{ FAVORITES : saves
```

Apply supabase/schema.sql followed by numbered files in supabase/migrations.

Local seed: `npm run seed`. Non-destructive and repeatable; existing records are preserved.

Fresh presentation seed counts: profiles: 40 (20 students, 20 landlords); listings: 26; leases: 22; charges: 44; payments: 22; inquiries: 21; favorites: 20; checkouts: 20. Subsequent real usage increases counts.

Test login: `student01@example.test` or `landlord01@example.test`; password `StudyOnly!2026`. Accounts 01–20 exist per role; passwords are hashed. These credentials belong only to fictional local/test users. Built-in quick demo identities remain available.

Cloud seed: `npm run seed:cloud` on a dedicated test project, with SUPABASE_SEED_SECRET and SEED_CONFIRM=DEDICATED_TEST_PROJECT supplied locally. The Node cloud seeder also requires DATABASE_URL. Cloud seeding is prepared, not executed or verified without your project. Existing account passwords are not overwritten.

Local data is intentionally ignored by Git; recreate it with the seed command.

## 12. Testing and evidence

`npm test` runs native tests. See [actual test output](docs/test-results.txt), [test plan](docs/TESTING.md) and [browser checks](docs/UI-CHECKS.md). External services are mocked in automated tests.

![Saved test report](docs/evidence/test-results.png)

Supabase Auth and provider callbacks still require verification against your real test project.

## 13. Deployment handoff

Deployment is deliberately not performed. See [handoff](docs/DEPLOYMENT-HANDOFF.md). Set the eventual URL in this README, GitHub About and the group sign-up Remarks. Local-only success is not proof of deployment.

## 14. AI first pass versus engineered

| Area | First pass | Engineered |
|---|---|---|
| Code structure | Single function / page | Routes, services, persistence, tests |
| Readability | Minimal structure | Named domain operations |
| Validation | No domain checks | Server validation and role checks |
| Error handling | Unhandled invalid inputs | Friendly failures and saved run errors |
| Security | No authenticated workflow | Scoped records and secret separation |
| Accessibility | Generic controls | Labels, status regions, keyboard controls |
| Responsiveness | Fixed width | Desktop and phone layouts |
| Performance | No domain caching / rounding | Cached API calls and exact domain calculations |
| Tests | Fails negative/boundary contracts | Native runner and comparison output |
| Documentation | Baseline prompt only | Setup, API, architecture and evidence |

![Before](docs/evidence/before-desktop.png)

![After](docs/evidence/after-desktop.png)

Open /compare. Baseline created during this update, not historic evidence. Kept in ai-slop/ and never served publicly as executable code. Run `npm run compare:test`; results are in docs/comparison-results.json. Expected baseline failures do not fail the production suite.

## 15. AI usage disclosure

OpenAI Codex assisted with the application foundation, requirements audit, code, tests, documentation and local visual QA. The Sites skill supplied local-only development guidance; PDF skill was used to read the requirements. Group members must review and understand the code and personally contribute genuine work. AI-generated work and commits made during this update are not evidence of all three members independently developing the system.

## 16. Contributors

| Name | GitHub username | Actual contribution |
|---|---|---|
| James Patrick Cabaluna | To supply | To record after personal work |
| Carl Justen Earl Sison | To supply | To record after personal work |
| Kyerbie Adam Bautista | nsxr100 (existing account) | Project owner; personally review and explain AI-assisted changes |

See [collaboration guide](docs/GITHUB.md), [presentation outline](docs/PRESENTATION.md), and [slides](docs/presentation.html). Speaking parts and personal contributions must be completed by the members themselves.

### HitPay update — December 8, 2026

Use DATA_MODE=demo with PAYMENT_MODE=hitpay-sandbox for local storage and HitPay sandbox, no Supabase needed. Modern event webhook /api/webhooks/hitpay requires endpoint salt and raw-body HMAC. Apply migration 003 after 002 for cloud storage. PHP/GCash sandbox support must be confirmed for the account; amounts are never silently converted to SGD. See [current setup](docs/HITPAY-SETUP.md). The native suite has 26 passing tests; earlier screenshots/reports remain historical. No real sandbox transaction is verified yet.

### Xendit option restored
PAYMENT_MODE=xendit-test now works with local demo data as well as Supabase. HitPay records remain intact. See [Xendit setup](docs/XENDIT-SETUP.md). Current native suite: 30 passing tests; production build passed. Real Xendit checkout verification is pending credentials.

### Profiles and password recovery
Both roles have My profile with display-name and current-password-verified password changes. Forgot password and single-use local reset links are implemented; real email sending requires configuration. See [setup guide](docs/ACCOUNT-RECOVERY.md). Email delivery is not configured or verified. Local reset tests use captured mail, not real emails. Native suite: 35 passing tests; browser profile/recovery checks passed on desktop and phone. Supabase users apply migration 004 and configure Auth recovery redirects.
