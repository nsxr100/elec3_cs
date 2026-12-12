# Haya rent CSV demonstrations

Eight fictional rent reports, each containing 20 rows plus the header. They use
the exact columns of Haya's Export report button: Tenant, Home, Month, Due date,
Rent, Paid, Balance, Status. Amounts are PHP. Statuses are snapshots evaluated
as of December 10, 2026; they do not recalculate automatically when opened later.

| File | Scenario |
|---|---|
| 01_upcoming_unpaid.csv | Unpaid rent due December 20; status Upcoming |
| 02_fully_paid.csv | Rent paid in full; balance zero |
| 03_partial_before_due.csv | Half paid, not yet due; status Partial |
| 04_overdue_unpaid.csv | Unpaid rent due December 5; status Overdue |
| 05_overdue_partial.csv | Half paid but past due; status Overdue |
| 06_mixed_rent_statuses.csv | Four Paid, four Partial, four Upcoming, and eight Overdue rows |
| 07_before_payment.csv | Overdue rent, with a mix of unpaid and half-paid balances |
| 08_after_payment.csv | Same tenants, homes, rent, month, and due dates as file 07, after all balances are paid |

Open these in Excel to explain rent calculations and reporting. Haya does not
have CSV import, so these files cannot be uploaded to execute a pipeline. For a
working application demonstration, create a charge and record a payment through
the app, then use Rent > Export report to download its actual results.

Balance = rent minus recorded payments, with a minimum of zero. Paid takes
priority when the balance is zero. Otherwise, past-due balances are Overdue;
non-overdue payments are Partial, and unpaid future charges are Upcoming.

These reports are examples, not real tenant records, payment receipts, or evidence
of Xendit transactions. They have not been loaded into local or cloud app storage.

Regenerate from cs_js with `node scripts/build-rent-csv-demos.js`.
The builder uses the application's actual chargeSummary function to verify the
calculations; verification.json contains totals and status counts for each file.
