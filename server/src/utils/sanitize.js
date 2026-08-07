const sanitizeHtml = require('sanitize-html');

const sanitizeText = (value) => {
    if (value === null || value === undefined) return value;
    const text = String(value);
    return sanitizeHtml(text, {
        allowedTags: [],
        allowedAttributes: {}
    }).trim();
};

module.exports = { sanitizeText };
