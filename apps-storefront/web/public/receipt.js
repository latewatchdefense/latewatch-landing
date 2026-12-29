function setStatus(message) {
  const status = document.querySelector('[data-receipt-status]');
  if (status) status.textContent = message;
}

function setError(message) {
  const error = document.querySelector('[data-receipt-error]');
  if (!error) return;
  error.hidden = !message;
  error.textContent = message || '';
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(date);
}

function addInvoiceLink(root, href, label) {
  if (!href) return;
  const p = document.createElement('p');
  const a = document.createElement('a');
  a.href = href;
  a.rel = 'noopener noreferrer';
  a.target = '_blank';
  a.textContent = label;
  p.append(a);
  root.append(p);
}

async function loadReceipt() {
  const sessionId = new URLSearchParams(window.location.search).get('session_id') || '';
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId) || sessionId.length > 66) {
    setStatus('');
    setError('This receipt link is missing or invalid.');
    return;
  }

  const response = await fetch(`/api/storefront/receipt?session_id=${encodeURIComponent(sessionId)}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.receipt) {
    setStatus('');
    setError(typeof data.error === 'string' ? data.error : 'This receipt could not be loaded.');
    return;
  }

  const receipt = data.receipt;
  document.querySelector('[data-order-number]').textContent = receipt.orderNumber;
  document.querySelector('[data-item]').textContent = receipt.item;
  document.querySelector('[data-amount]').textContent = receipt.amountPaid;
  if (receipt.amountDiscount) {
    const discountRow = document.querySelector('[data-discount-row]');
    const discountValue = document.querySelector('[data-discount]');
    if (discountRow) discountRow.hidden = false;
    if (discountValue) discountValue.textContent = receipt.amountDiscount;
  }
  document.querySelector('[data-date]').textContent = `${formatDate(receipt.date)} UTC`;
  document.querySelector('[data-email]').textContent = receipt.emailMasked || 'Not provided';
  document.querySelector('[data-session-note]').textContent =
    `Checkout reference ${receipt.sessionId}. Paste this cs_ code in Late Watch Intel™ if you need to restore Pro.`;

  if (receipt.licenseKey) {
    const row = document.querySelector('[data-license-row]');
    const value = document.querySelector('[data-license]');
    if (row) row.hidden = false;
    if (value) value.textContent = receipt.licenseKey;
  } else {
    const inactive = document.querySelector('[data-license-inactive]');
    if (inactive) inactive.hidden = false;
  }

  const links = document.querySelector('[data-invoice-links]');
  if (links) {
    links.replaceChildren();
    addInvoiceLink(links, receipt.invoiceUrl, 'View Stripe invoice');
    addInvoiceLink(links, receipt.invoicePdfUrl, 'Download invoice PDF');
  }

  const billing = document.querySelector('[data-billing-link]');
  if (billing && receipt.canManageBilling) {
    billing.hidden = false;
    billing.href = `/billing/?session_id=${encodeURIComponent(receipt.sessionId)}`;
  }

  const card = document.querySelector('[data-receipt]');
  if (card) card.hidden = false;
  setStatus('');
}

document.querySelector('[data-print-receipt]')?.addEventListener('click', () => {
  window.print();
});

loadReceipt().catch(() => {
  setStatus('');
  setError('This receipt could not be loaded.');
});
