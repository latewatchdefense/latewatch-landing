const CHECKOUT_URL_PREFIX = 'https://checkout.stripe.com/';
const PLANS = new Set(['monthly', 'yearly', 'lifetime']);

function selectedPlan() {
  const params = new URLSearchParams(window.location.search);
  const fromQuery = params.get('plan') || '';
  const checked = document.querySelector('[data-plan-options] input[type="radio"]:checked');
  const plan = checked?.value || fromQuery || 'yearly';
  return PLANS.has(plan) ? plan : 'yearly';
}

function planLabel(plan) {
  if (plan === 'monthly') return 'Monthly subscription';
  if (plan === 'yearly') return 'Yearly subscription';
  return 'Lifetime unlock';
}

function billingTerms(plan) {
  if (plan === 'lifetime') {
    return 'Lifetime is a one-time payment. It does not renew. Direct Android storefront licenses work only in the direct-download Android build. They cannot be transferred to or from Apple App Store or Google Play purchases.';
  }
  if (plan === 'monthly') {
    return 'Monthly renews automatically each month until you cancel. Cancel anytime in the Stripe billing portal (Manage billing on your receipt), through https://latewatchdefense.com/contact/, or by emailing support@latewatchdefense.com. Access continues through the paid period after cancellation. Direct Android storefront licenses work only in the direct-download Android build. They cannot be transferred to or from Apple App Store or Google Play purchases.';
  }
  return 'Yearly renews automatically each year until you cancel. Cancel anytime in the Stripe billing portal (Manage billing on your receipt), through https://latewatchdefense.com/contact/, or by emailing support@latewatchdefense.com. Access continues through the paid period after cancellation. Direct Android storefront licenses work only in the direct-download Android build. They cannot be transferred to or from Apple App Store or Google Play purchases.';
}

function setError(message) {
  const error = document.querySelector('[data-checkout-error]');
  if (!error) return;
  if (message) {
    error.hidden = false;
    error.textContent = message;
    return;
  }
  error.hidden = true;
  error.textContent = '';
}

function renderPlans(plans, current) {
  const root = document.querySelector('[data-plan-options]');
  if (!root) return;
  root.replaceChildren();
  for (const plan of plans) {
    const label = document.createElement('label');
    label.className = 'plan-option';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'intel-plan';
    input.value = plan.plan;
    input.checked = plan.plan === current;
    const name = document.createElement('span');
    name.className = 'plan-name';
    name.textContent = planLabel(plan.plan);
    const price = document.createElement('span');
    price.className = 'plan-price';
    price.textContent = plan.formattedPrice;
    label.append(input, name, price);
    root.append(label);
  }
}

function fillSummary(plans) {
  const planId = selectedPlan();
  const plan = plans.find((entry) => entry.plan === planId) || plans[0];
  if (!plan) return;
  const summary = document.querySelector('[data-summary]');
  const status = document.querySelector('[data-catalog-status]');
  const button = document.querySelector('[data-continue-checkout]');
  document.querySelector('[data-plan-label]').textContent = planLabel(plan.plan);
  document.querySelector('[data-price]').textContent = plan.formattedPrice;
  document.querySelector('[data-billing-terms]').textContent = billingTerms(plan.plan);
  if (summary) summary.hidden = false;
  if (status) status.textContent = '';
  if (button) button.disabled = false;
}

async function loadCatalog() {
  const response = await fetch('/api/storefront/catalog');
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(data.plans) || data.plans.length === 0) {
    throw new Error(
      typeof data.error === 'string' ? data.error : 'Current prices could not be loaded.',
    );
  }
  return data.plans;
}

const canceled = document.querySelector('[data-canceled]');
if (canceled && new URLSearchParams(window.location.search).get('canceled') === '1') {
  canceled.hidden = false;
}

let catalogPlans = [];

loadCatalog()
  .then((plans) => {
    catalogPlans = plans;
    renderPlans(plans, selectedPlan());
    fillSummary(plans);
  })
  .catch((error) => {
    const status = document.querySelector('[data-catalog-status]');
    if (status) status.textContent = '';
    setError(error instanceof Error ? error.message : 'Current prices could not be loaded.');
  });

document.querySelector('[data-plan-options]')?.addEventListener('change', () => {
  fillSummary(catalogPlans);
});

document.querySelector('[data-continue-checkout]')?.addEventListener('click', async (event) => {
  const button = event.currentTarget;
  if (!(button instanceof HTMLButtonElement) || button.disabled) return;
  button.disabled = true;
  button.textContent = 'Opening secure payment…';
  setError('');
  try {
    const response = await fetch('/api/storefront/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appId: 'com.latewatchdefense.intel',
        plan: selectedPlan(),
      }),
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
