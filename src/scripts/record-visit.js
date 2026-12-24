function isNewVisit() {
  if (navigator.webdriver) return false;

  const navigation = performance.getEntriesByType?.('navigation')?.[0];
  const type = navigation && navigation.type;
  if (type === 'reload' || type === 'back_forward') return false;

  const referrer = document.referrer;
  if (!referrer) return true;

  try {
    return new URL(referrer).host !== location.host;
  } catch {
    return true;
  }
}

function recordVisit() {
  try {
    if (!isNewVisit()) return;
    fetch('/api/visit', {
      method: 'POST',
      keepalive: true,
      credentials: 'omit',
    }).catch(() => {});
  } catch {
    // Counting must never block or break the page.
  }
}

recordVisit();
