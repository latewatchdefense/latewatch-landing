/** Stripe Checkout Session IDs are at most 66 characters. */
export const CHECKOUT_SESSION_ID_MAX_LENGTH = 66;

const CHECKOUT_SESSION_ID_PATTERN = /^cs_(test|live)_[A-Za-z0-9]+$/;

export function isCheckoutSessionId(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= CHECKOUT_SESSION_ID_MAX_LENGTH &&
    CHECKOUT_SESSION_ID_PATTERN.test(trimmed)
  );
}

export function readCheckoutSessionId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return isCheckoutSessionId(trimmed) ? trimmed : null;
}
