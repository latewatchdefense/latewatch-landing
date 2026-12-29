export function checkoutPaymentAllowsAccess(session: {
  payment_status?: unknown;
  amount_total?: unknown;
}): boolean {
  if (session.payment_status === 'paid') return true;
  return session.payment_status === 'no_payment_required' && session.amount_total === 0;
}
