const CHECKOUT_ENDPOINT = '/api/storefront/checkout';

function setNote(element, message) {
  if (element) element.textContent = message;
}

async function copyText(value) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const field = document.createElement('textarea');
  field.value = value;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.left = '-9999px';
  document.body.appendChild(field);
  field.select();
  document.execCommand('copy');
  field.remove();
}

document.querySelectorAll('[data-copy-sha]').forEach((button) => {
  button.addEventListener('click', async () => {
    const value = button.getAttribute('data-copy-sha') || '';
    const note = button.closest('.sha-panel')?.querySelector('[data-copy-note]');
    if (!value || value.startsWith('PLACEHOLDER_')) {
      setNote(note, 'SHA-256 will be published after the signed APK upload.');
      return;
    }
    try {
      await copyText(value);
      setNote(note, 'SHA-256 copied.');
    } catch {
      setNote(note, 'Copy failed. Select the checksum and copy it manually.');
    }
  });
});

document.querySelectorAll('[data-pro-upgrade]').forEach((button) => {
  button.addEventListener('click', async () => {
    const appId = button.getAttribute('data-app-id');
    const plan = button.getAttribute('data-plan') || 'yearly';
    const note = button.closest('.app-card')?.querySelector('[data-checkout-note]');
    button.setAttribute('disabled', 'true');
    setNote(note, 'Checking Pro Upgrade availability…');

    try {
      const response = await fetch(CHECKOUT_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appId, plan }),
      });
      const payload = await response.json().catch(() => ({}));

      if (response.ok && payload.url) {
        window.location.assign(payload.url);
        return;
      }

      if (response.status === 503 || response.status === 404 || !payload.error) {
        setNote(
          note,
          'Pro Upgrade is in sandbox / coming-soon state. Stripe Checkout is not live on this storefront yet.',
        );
        return;
      }

      setNote(note, payload.error || 'Pro Upgrade is unavailable right now.');
    } catch {
      setNote(
        note,
        'Pro Upgrade is in sandbox / coming-soon state. Stripe Checkout is not reachable from this preview.',
      );
    } finally {
      button.removeAttribute('disabled');
    }
  });
});
