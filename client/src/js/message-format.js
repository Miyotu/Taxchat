// Formatting of message text, the same in direct messages, groups and servers:
// **bold**, *italic* or _italic_, __underline__, ~~strike~~, ||spoiler||, > quote,
// `code` and ```blocks```. Also the shortcuts and the small bar for selected text.
(function () {
'use strict';

const URL_PATTERN = /\bhttps?:\/\/[^\s<]+[^\s<.,:;"')\]!?*~|]/g;
const CODE_BLOCK = /```(?:([\w+#-]*)\n)?([\s\S]+?)```\n?/g;
const INLINE_CODE = /`([^`\n]+)`/g;
const SPOILER = /\|\|([\s\S]+?)\|\|/;
const MAX_DEPTH = 6;

// Single markers only count next to a word edge, so 2*3*4 and snake_case_names stay.
const RULES = [
    ['spoiler', SPOILER],
    ['bold', /\*\*(?=\S)([\s\S]*?\S)\*\*(?!\*)/],
    ['underline', /(?<![\p{L}\p{N}_@\\])__(?=\S)([\s\S]*?\S)__(?![\p{L}\p{N}_])/u],
    ['strike', /~~(?=\S)([\s\S]*?\S)~~/],
    ['italic', /(?<![\p{L}\p{N}*\\])\*(?=[^\s*])([\s\S]*?[^\s*])\*(?![\p{L}\p{N}*])/u],
    ['italic', /(?<![\p{L}\p{N}_@\\])_(?=[^\s_])([\s\S]*?[^\s_])_(?![\p{L}\p{N}_])/u]
];
const WRAP = {
    bold: (html) => `<strong>${html}</strong>`,
    italic: (html) => `<em>${html}</em>`,
    underline: (html) => `<u>${html}</u>`,
    strike: (html) => `<s>${html}</s>`,
    spoiler: (html) => `<span class="msg-spoiler" role="button" tabindex="0" aria-label="Spoiler, göstermek için tıkla"><span>${html}</span></span>`
};

// Private-use characters stand in for finished pieces (links, code) while the rest is parsed.
const HOLD_OPEN = '\uE000';
const HOLD_CLOSE = '\uE001';
const HOLD = /\uE000(\d+)\uE001/g;
// The server stores < > & as entities; everything is escaped again when it is drawn.
const ENTITIES = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' };
const decode = (text) => String(text || '').replace(/&(?:lt|gt|quot|#39|amp);/g, (entity) => ENTITIES[entity]);
const clean = (text) => decode(text).replace(/[\uE000\uE001]/g, '');

function escape(text) {
    return String(text).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function inline(text, plain, depth = 0) {
    if (!text) return '';
    let first = null;
    if (depth < MAX_DEPTH) {
        RULES.forEach(([kind, pattern]) => {
            const match = pattern.exec(text);
            if (match && (!first || match.index < first.match.index)) first = { kind, match };
        });
    }
    if (!first) return plain(text);
    const { kind, match } = first;
    return plain(text.slice(0, match.index))
        + WRAP[kind](inline(match[1], plain, depth + 1))
        + inline(text.slice(match.index + match[0].length), plain, depth);
}

function quotes(text, render) {
    const parts = [];
    text.split('\n').forEach((line) => {
        const quoted = /^>\s(.*)$/.exec(line);
        const kind = quoted ? 'quote' : 'text';
        if (parts.at(-1)?.kind !== kind) parts.push({ kind, lines: [] });
        parts.at(-1).lines.push(quoted ? quoted[1] : line);
    });
    return parts.map(({ kind, lines }) => {
        const html = render(lines.join('\n'));
        return kind === 'quote' ? `<blockquote class="msg-quote">${html}</blockquote>` : html;
    }).join('');
}

/**
 * Safe HTML for a message. plain(text) must escape its text and may add emojis and
 * mentions; codeBlock(code, language) draws a block.
 */
function format(source, { plain, codeBlock }) {
    const held = [];
    const hold = (html) => `${HOLD_OPEN}${held.push(html) - 1}${HOLD_CLOSE}`;
    const text = clean(source)
        .replace(CODE_BLOCK, (_match, language, code) => hold(codeBlock(code, (language || '').toLowerCase())))
        .replace(INLINE_CODE, (_match, code) => hold(`<code class="inline-code">${escape(code)}</code>`))
        .replace(URL_PATTERN, (url) => {
            const safe = escape(url);
            return hold(`<a href="${safe}" data-url="${safe}" class="external-link" target="_blank" rel="noopener noreferrer">${safe}</a>`);
        });
    return quotes(text, (part) => inline(part, plain))
        .replace(/\n/g, '<br>')
        .replace(HOLD, (_match, index) => held[Number(index)] ?? '');
}

/** One line of text for notifications, replies and lists. Never gives a spoiler away. */
function toPlain(source) {
    const held = [];
    const hold = (value) => `${HOLD_OPEN}${held.push(value) - 1}${HOLD_CLOSE}`;
    let text = clean(source)
        .replace(CODE_BLOCK, (_match, _language, code) => hold(code.trim()))
        .replace(INLINE_CODE, (_match, code) => hold(code))
        .replace(new RegExp(SPOILER.source, 'g'), '▒▒▒▒')
        .replace(URL_PATTERN, (url) => hold(url))
        .replace(/^>\s/gm, '');
    RULES.slice(1).forEach(([, pattern]) => {
        const all = new RegExp(pattern.source, `${pattern.flags}g`);
        text = text.replace(all, '$1');
    });
    return text.replace(HOLD, (_match, index) => held[Number(index)] ?? '');
}

/** The link that gets a preview: not one inside code or a spoiler. */
function previewUrl(source) {
    const text = clean(source).replace(CODE_BLOCK, ' ').replace(INLINE_CODE, ' ').replace(new RegExp(SPOILER.source, 'g'), ' ');
    return text.match(URL_PATTERN)?.find((url) => !/aethrowire\.com\/invite\//i.test(url)) || null;
}

// ---- Spoilers -----------------------------------------------------------------------

function reveal(event) {
    const spoiler = event.target.closest?.('.msg-spoiler:not(.is-open)');
    if (!spoiler) return;
    // The first click only uncovers: a link below is not opened by it.
    event.preventDefault();
    event.stopPropagation();
    spoiler.classList.add('is-open');
    spoiler.removeAttribute('role');
    spoiler.removeAttribute('tabindex');
    spoiler.removeAttribute('aria-label');
}
document.addEventListener('click', reveal, true);
document.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.classList?.contains('msg-spoiler')) reveal(event);
}, true);

// ---- Writing: shortcuts and the bar over selected text ------------------------------

const TOOLS = [
    { mark: '**', label: '<b>B</b>', title: 'Kalın (Ctrl+B)', key: 'KeyB' },
    { mark: '*', label: '<i>I</i>', title: 'İtalik (Ctrl+I)', key: 'KeyI' },
    { mark: '__', label: '<u>U</u>', title: 'Altı çizili (Ctrl+U)', key: 'KeyU' },
    { mark: '~~', label: '<s>S</s>', title: 'Üstü çizili (Ctrl+Shift+X)', key: 'KeyX', shift: true },
    { mark: '> ', label: '❝', title: 'Alıntı', line: true },
    { mark: '`', label: '&lt;/&gt;', title: 'Kod' },
    { mark: '||', label: '👁', title: 'Spoiler' }
];
const FIELDS = '#message-input, #server-message-input, .srv-msg-editor textarea, .message-edit-input';
let bar = null;
let field = null;

function insert(input, start, end, text) {
    input.focus();
    input.setSelectionRange(start, end);
    // Keeps Ctrl+Z working; assigning .value would not.
    if (!document.execCommand('insertText', false, text)) input.setRangeText(text, start, end, 'end');
}

function apply(input, tool) {
    const { value } = input;
    let { selectionStart: start, selectionEnd: end } = input;
    if (tool.line) {
        start = value.lastIndexOf('\n', start - 1) + 1;
        const lines = value.slice(start, end).split('\n');
        const quoted = lines.every((line) => line.startsWith(tool.mark));
        const text = lines.map((line) => (quoted ? line.slice(tool.mark.length) : tool.mark + line)).join('\n');
        insert(input, start, end, text);
        input.setSelectionRange(start, start + text.length);
        return;
    }
    // Markers around spaces do nothing, so the selection shrinks to the words.
    while (start < end && /\s/.test(value[start])) start += 1;
    while (end > start && /\s/.test(value[end - 1])) end -= 1;
    const { mark } = tool;
    const size = mark.length;
    const before = value.slice(0, start);
    const after = value.slice(end);
    const run = (text, fromEnd) => (fromEnd ? /\**$/ : /^\**/).exec(text)[0].length;
    // A single * next to ** belongs to bold, not to italic.
    const marked = before.endsWith(mark) && after.startsWith(mark)
        && (mark !== '*' || (run(before, true) !== 2 && run(after, false) !== 2));
    const text = value.slice(start, end);
    if (marked) {
        insert(input, start - size, end + size, text);
        input.setSelectionRange(start - size, end - size);
    } else {
        insert(input, start, end, mark + text + mark);
        input.setSelectionRange(start + size, end + size);
    }
}

function hideBar() {
    bar?.classList.add('hidden');
}

function showBar(input) {
    if (!bar) {
        bar = document.createElement('div');
        bar.className = 'format-bar hidden';
        bar.setAttribute('role', 'toolbar');
        bar.setAttribute('aria-label', 'Yazı biçimi');
        bar.innerHTML = TOOLS.map((tool, index) => `<button type="button" data-tool="${index}" title="${tool.title}" aria-label="${tool.title}">${tool.label}</button>`).join('');
        bar.addEventListener('mousedown', (event) => event.preventDefault()); // keeps the selection
        bar.addEventListener('click', (event) => {
            const button = event.target.closest('[data-tool]');
            if (button && field) apply(field, TOOLS[Number(button.dataset.tool)]);
        });
        document.body.appendChild(bar);
    }
    field = input;
    bar.classList.remove('hidden');
    const box = input.getBoundingClientRect();
    const size = bar.getBoundingClientRect();
    bar.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - size.width - 8))}px`;
    bar.style.top = `${Math.max(8, box.top - size.height - 10)}px`;
}

document.addEventListener('selectionchange', () => {
    const input = document.activeElement;
    if (input?.matches?.(FIELDS) && input.selectionEnd > input.selectionStart) showBar(input);
    else hideBar();
});
document.addEventListener('focusout', hideBar);
window.addEventListener('resize', hideBar);
document.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || !event.target.matches?.(FIELDS)) return;
    const tool = TOOLS.find((item) => item.key === event.code && !!item.shift === event.shiftKey);
    if (!tool) return;
    event.preventDefault();
    apply(event.target, tool);
});

window.MessageFormat = { format, toPlain, previewUrl, decode };
})();
