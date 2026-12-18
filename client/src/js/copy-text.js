// Copies text from any page of the app. Rejects only when both ways fail.
window.copyText = async function copyText(value) {
    const text = String(value ?? '');
    try {
        await navigator.clipboard.writeText(text);
        return;
    } catch (_error) {
        // No permission, no focus or an older desktop build: copy a selection instead.
    }
    const focused = document.activeElement;
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    focused?.focus?.({ preventScroll: true });
    if (!copied) throw new Error('Panoya kopyalanamadı');
};
