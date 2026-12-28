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

const CHECKOUT_URL_PREFIX = 'https://checkout.stripe.com/';
const PRO_LABEL = 'Pro Upgrade';
const LOADING_LABEL = 'Opening Stripe Checkout…';
const CHECKOUT_PLANS = new Set(['monthly', 'yearly', 'lifetime']);

function selectedPlan(card) {
  const checked = card?.querySelector('[data-plan-selector] input[type="radio"]:checked');
  const plan = checked?.value || 'yearly';
  return CHECKOUT_PLANS.has(plan) ? plan : 'yearly';
}

function isStripeCheckoutUrl(url) {
  return typeof url === 'string' && url.startsWith(CHECKOUT_URL_PREFIX);
}

function setCheckoutError(card, message) {
  const error = card?.querySelector('[data-checkout-error]');
  if (!error) return;
  if (message) {
    error.hidden = false;
    error.textContent = message;
    return;
  }
  error.hidden = true;
  error.textContent = '';
}

document.querySelectorAll('[data-copy-sha]').forEach((button) => {
  button.addEventListener('click', async () => {
    const value = button.getAttribute('data-copy-sha') || '';
    const note = button.closest('.sha-panel')?.querySelector('[data-copy-note]');
    if (!/^[0-9a-f]{64}$/i.test(value)) {
      setNote(note, 'SHA-256 is not available for this app yet.');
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

document.querySelectorAll('[data-plan-selector]').forEach((fieldset) => {
  fieldset.addEventListener('change', () => {
    const card = fieldset.closest('.app-card');
    const button = card?.querySelector('[data-pro-upgrade]');
    if (button) button.setAttribute('data-plan', selectedPlan(card));
  });
});

document.querySelectorAll('[data-pro-upgrade]').forEach((button) => {
  button.addEventListener('click', async () => {
    if (button.disabled) return;

    const card = button.closest('.app-card');
    const appId = button.getAttribute('data-app-id') || '';
    const plan = selectedPlan(card);
    button.setAttribute('data-plan', plan);
    button.disabled = true;
    button.textContent = LOADING_LABEL;
    setCheckoutError(card, '');

    try {
      const response = await fetch('/api/storefront/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appId, plan }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && isStripeCheckoutUrl(data.url)) {
        window.location.assign(data.url);
        return;
      }
      const apiError =
        typeof data.error === 'string' && data.error.trim()
          ? data.error
          : 'Checkout could not be started. Try again.';
      throw new Error(apiError);
    } catch (error) {
      button.disabled = false;
      button.textContent = PRO_LABEL;
      setCheckoutError(
        card,
        error instanceof Error ? error.message : 'Checkout could not be started. Try again.',
      );
    }
  });
});

const previewButtons = Array.from(document.querySelectorAll('[data-preview-open]'));
const lightbox = document.getElementById('preview-lightbox');
const lightboxImage = lightbox?.querySelector('[data-lightbox-img]');
const lightboxWebp = lightbox?.querySelector('[data-lightbox-webp]');
const lightboxCaption = lightbox?.querySelector('[data-lightbox-caption]');
const lightboxAlt = lightbox?.querySelector('[data-lightbox-alt]');
const lightboxClose = lightbox?.querySelector('[data-lightbox-close]');
const lightboxPrev = lightbox?.querySelector('[data-lightbox-prev]');
const lightboxNext = lightbox?.querySelector('[data-lightbox-next]');

let lightboxIndex = 0;
let lightboxTrigger = null;

function previewCount() {
  return previewButtons.length;
}

function showPreview(index) {
  if (!previewCount() || !lightboxImage || !lightboxWebp || !lightboxCaption || !lightboxAlt) {
    return;
  }
  lightboxIndex = ((index % previewCount()) + previewCount()) % previewCount();
  const button = previewButtons[lightboxIndex];
  const webp = button.getAttribute('data-preview-webp') || '';
  const png = button.getAttribute('data-preview-png') || '';
  const alt = button.getAttribute('data-preview-alt') || '';
  const caption = button.getAttribute('data-preview-caption') || '';
  lightboxWebp.setAttribute('srcset', webp);
  lightboxImage.setAttribute('src', png);
  lightboxImage.alt = alt;
  lightboxCaption.textContent = caption;
  lightboxAlt.textContent = alt;
}

function openLightbox(index, trigger) {
  if (!(lightbox instanceof HTMLDialogElement) || !previewCount()) return;
  lightboxTrigger = trigger instanceof HTMLElement ? trigger : null;
  showPreview(index);
  if (!lightbox.open) lightbox.showModal();
  if (lightboxClose instanceof HTMLElement) lightboxClose.focus();
}

function closeLightbox() {
  if (lightbox instanceof HTMLDialogElement && lightbox.open) lightbox.close();
}

previewButtons.forEach((button, index) => {
  button.addEventListener('click', () => {
    openLightbox(index, button);
  });
});

lightboxClose?.addEventListener('click', () => {
  closeLightbox();
});

lightboxPrev?.addEventListener('click', () => {
  showPreview(lightboxIndex - 1);
});

lightboxNext?.addEventListener('click', () => {
  showPreview(lightboxIndex + 1);
});

lightbox?.addEventListener('click', (event) => {
  if (event.target === lightbox) closeLightbox();
});

lightbox?.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeLightbox();
    return;
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    showPreview(lightboxIndex - 1);
  }
  if (event.key === 'ArrowRight') {
    event.preventDefault();
    showPreview(lightboxIndex + 1);
  }
});

lightbox?.addEventListener('close', () => {
  if (lightboxTrigger instanceof HTMLElement) lightboxTrigger.focus();
  lightboxTrigger = null;
});

const stickyHeader = document.querySelector('.site-header');

function syncStorefrontHeaderHeight() {
  if (!(stickyHeader instanceof HTMLElement)) return;
  const height = Math.ceil(stickyHeader.getBoundingClientRect().height);
  if (height > 0) {
    document.documentElement.style.setProperty('--storefront-header-height', `${height}px`);
  }
}

syncStorefrontHeaderHeight();
if (stickyHeader instanceof HTMLElement && 'ResizeObserver' in window) {
  new ResizeObserver(syncStorefrontHeaderHeight).observe(stickyHeader);
}
