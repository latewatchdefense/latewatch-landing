export function checkoutPaymentAllowsAccess(session: {
  payment_status?: string | null;
  amount_total?: number | null;
}): boolean {
  if (session.payment_status === "paid") {
    return true;
  }
  return session.payment_status === "no_payment_required" && session.amount_total === 0;
}
