const getBlocklist = () => {
    const raw = process.env.LINK_BLOCKLIST || '';
    return raw.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
};

const getLinkWarnings = (content) => {
    if (!content) return [];
    const urls = content.match(/https?:\/\/[^\s]+/g) || [];
    const blocklist = getBlocklist();
    const warnings = [];

    urls.forEach((raw) => {
        try {
            const url = new URL(raw);
            const host = url.hostname.toLowerCase();
            const isBlocked = blocklist.some(entry => host === entry || host.endsWith(`.${entry}`));
            if (isBlocked) {
                warnings.push({ url: raw, reason: 'blocklist' });
            }
        } catch (error) {
            warnings.push({ url: raw, reason: 'invalid' });
        }
    });

    return warnings;
};

module.exports = { getLinkWarnings };
