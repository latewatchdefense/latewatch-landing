const CHECKOUT_URL_PREFIX = 'https://checkout.stripe.com/';

function setError(message) {
  const error = document.querySelector('[data-checkout-error]');
  if (!error) return;
  error.hidden = !message;
  error.textContent = message || '';
}

let selectedPriceId = '';

async function loadCatalog() {
  const response = await fetch('/api/checkout/catalog');
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(data.products) || data.products.length === 0) {
    throw new Error(
      typeof data.error === 'string' ? data.error : 'Current prices could not be loaded.',
    );
  }
  return data.products[0];
}

if (new URLSearchParams(window.location.search).get('canceled') === '1') {
  const canceled = document.querySelector('[data-canceled]');
  if (canceled) canceled.hidden = false;
}

loadCatalog()
  .then((product) => {
    selectedPriceId = product.priceId;
    const productEl = document.querySelector('[data-product]');
    const priceEl = document.querySelector('[data-price]');
    const summary = document.querySelector('[data-summary]');
    const status = document.querySelector('[data-catalog-status]');
    const button = document.querySelector('[data-continue-checkout]');
    if (productEl) productEl.textContent = product.name;
    if (priceEl) priceEl.textContent = product.formattedPrice;
    if (summary) summary.hidden = false;
    if (status) status.textContent = '';
    if (button) button.disabled = false;
  })
  .catch((error) => {
    const status = document.querySelector('[data-catalog-status]');
    if (status) status.textContent = '';
    setError(error instanceof Error ? error.message : 'Current prices could not be loaded.');
  });

document.querySelector('[data-continue-checkout]')?.addEventListener('click', async (event) => {
  const button = event.currentTarget;
  if (!(button instanceof HTMLButtonElement) || button.disabled || !selectedPriceId) return;
  button.disabled = true;
  button.textContent = 'Opening secure payment…';
  setError('');
  try {
    const response = await fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ priceId: selectedPriceId, quantity: 1 }),
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok && typeof data.url === 'string' && data.url.startsWith(CHECKOUT_URL_PREFIX)) {
      window.location.assign(data.url);
      return;
    }
    throw new Error(
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : 'Checkout could not be started. Try again.',
    );
  } catch (error) {
    button.disabled = false;
    button.textContent = 'Continue to secure payment';
    setError(error instanceof Error ? error.message : 'Checkout could not be started. Try again.');
  }
});
