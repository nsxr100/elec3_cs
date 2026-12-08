# REST API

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

## Account management

- PUT /api/account/profile: authenticated, JSON {name}; cannot alter role/email/id.
- POST /api/account/password: local authenticated, {current_password,password}; revokes other sessions.
- POST /api/auth/forgot-password: local public, {email}; generic response, rate limit, no tokens returned. Returns 503 if email is not configured.
- POST /api/auth/reset-password: local public, {token,password}; single-use 15-minute token, rate limit, revokes all local sessions.
- Supabase password/recovery operations use Supabase Auth in the browser; profile changes use the own-record API with column-level grants and RLS.
