# Advance rent and security deposits

New listing forms default to one month advance and one month deposit. Landlords can choose zero or one month advance and zero, one or two months deposit, and enter the deposit refund/deduction terms. These are Haya's supported product limits, not a determination of legal coverage for every rental.

Listings and inquiry forms show advance, deposit and the upfront total. With no advance, regular rent is billed separately and excluded from that upfront total. The first version uses calendar-month billing and does not automatically prorate a mid-month arrival; the agreement preview makes the first-month treatment explicit.

Adding a tenant snapshots the agreed monthly rent, advance amount, deposit amount and deposit policy. Required advance and deposit charges are created atomically, due at the tenancy start date. Advance covers that first calendar month. A database uniqueness rule prevents another monthly-rent charge for the same period. Deposits have their own charge type and do not occupy a rent month.

Each charge is paid in full through the existing Xendit TEST / sandbox flow, or recorded as an offline payment already received. Returning from checkout does not settle it: the existing verified provider confirmation handles that. Payment references and settlement remain idempotent. Payment history and exported charge reports identify the charge type; rent collection totals exclude deposits. Existing accounts, charges and tenancies are not assigned new move-in debts.

The Security deposits section tracks collected funds, actual bank interest, documented deductions, refunds already returned, and the amount still held. Only the owning landlord can record entries, with a positive amount, date, reason and unique supporting document/transaction reference. Students can read only their own deposit history. Entries are append-only through an authorized database function, which locks the deposit charge and prevents spending more than the held balance. A deposit must be fully paid before settlement entries are recorded.

Refund entries do not call a gateway refund API or transfer money. The landlord must return funds outside Haya before recording the refund. Haya is not an escrow or bank account. All Xendit transactions remain TEST transactions, not real collections.

The notification outbox labels advance/deposit payment receipts and does not send rent reminders for deposit charges. New deposit entries participate in authorized Supabase realtime updates.

## Deployment

Apply after migration 013 (email outbox), using the configured backend database credentials:

```powershell
node scripts/migrate-move-in.js
```

Then deploy the code. No additional environment variables or API keys are needed. The migration is repeatable, does not backfill debts, and retains existing charge/payment records. Run `npm.cmd test` and `npm.cmd run build` for local checks.

## Design references

- [RA 9653, particularly Sections 3 and 7](https://lawphil.net/statutes/repacts/ra2009/ra_9653_2009.html): covered rentals, advance/deposit limits, deposit interest and permitted deductions.
- [AUP dormitory/apartment procedure](https://www.aup.edu.ph/?page_id=3059): an example of one month's advance and one month's deposit.
- [UP Manila Phi House explanation](https://www.upm.edu.ph/cpt_news/phi-house-tenants-welfare-a-upm-admin-priority/): distinct advance and refundable breakage deposit.

These examples informed the workflow; a property's actual agreement and applicable regulations still determine its obligations. Do not automatically forfeit deposits or promise a universal refund deadline.
