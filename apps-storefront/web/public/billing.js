const PORTAL_PREFIX = 'https://billing.stripe.com/';

function sessionIdFromQuery() {
  return new URLSearchParams(window.location.search).get('session_id') || '';
}

function isSessionId(value) {
  return /^cs_(test|live)_[A-Za-z0-9]+$/.test(value) && value.length <= 66;
}

function setError(message) {
  const error = document.querySelector('[data-billing-error]');
  if (!error) return;
  error.hidden = !message;
  error.textContent = message || '';
}

const button = document.querySelector('[data-open-portal]');
const sessionId = sessionIdFromQuery();
if (button instanceof HTMLButtonElement && isSessionId(sessionId)) {
  button.disabled = false;
  const status = document.querySelector('[data-billing-status]');
  if (status) {
    status.textContent =
      'Continue to the Stripe customer portal to manage this Late Watch Intel™ purchase.';
  }
}

button?.addEventListener('click', async () => {
  if (!(button instanceof HTMLButtonElement) || button.disabled) return;
  if (!isSessionId(sessionId)) {
    setError('Open billing from your payment receipt.');
    return;
  }
  button.disabled = true;
  setError('');
  try {
    const response = await fetch('/api/storefront/billing-portal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ sessionId }),
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok && typeof data.url === 'string' && data.url.startsWith(PORTAL_PREFIX)) {
      window.location.assign(data.url);
      return;
    }
    throw new Error(
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : 'Billing could not be opened. Try again from your receipt.',
    );
  } catch (error) {
    button.disabled = false;
    setError(
      error instanceof Error ? error.message : 'Billing could not be opened. Try again from your receipt.',
    );
  }
});
