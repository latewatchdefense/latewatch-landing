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
