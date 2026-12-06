// First-pass comparison baseline, generated during the requirements update.
export function rentBalance(amount, payments) {
  return amount - payments.reduce((sum, payment) => sum + payment.amount, 0);
}
