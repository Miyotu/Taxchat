// Fetches title/description/image for a link posted in chat. The URL comes from
// users, so every connection (redirects included) is limited to public addresses.
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');

const HTML_LIMIT = 512 * 1024;
const IMAGE_LIMIT = 600 * 1024;
const TIMEOUT_MS = 6000;
const CACHE_MS = 60 * 60 * 1000;
const CACHE_SIZE = 100;
const cache = new Map();

const blocked = new net.BlockList();
[
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
    ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
    ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
].forEach(([address, prefix]) => blocked.addSubnet(address, prefix, 'ipv4'));
// Only global unicast IPv6 (2000::/3) is allowed, minus ranges that embed IPv4.
const globalV6 = new net.BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const blockedV6 = new net.BlockList();
[['2001::', 23], ['2001:db8::', 32], ['2002::', 16]].forEach(([address, prefix]) => blockedV6.addSubnet(address, prefix, 'ipv6'));

function isPublicAddress(address) {
    const family = net.isIP(address);
    if (family === 4) return !blocked.check(address, 'ipv4');
    if (family === 6) return globalV6.check(address, 'ipv6') && !blockedV6.check(address, 'ipv6');
    return false;
}

// Checked at connect time, so a name cannot resolve to something else afterwards.
function safeLookup(hostname, options, callback) {
    dns.lookup(hostname, { all: true, family: options?.family || 0 }, (error, addresses) => {
        if (error) return callback(error);
        if (!addresses.length || addresses.some((entry) => !isPublicAddress(entry.address))) {
            return callback(new Error('Address not allowed'));
        }
        if (options?.all) return callback(null, addresses);
        return callback(null, addresses[0].address, addresses[0].family);
    });
}

function parseTarget(value, base) {
    let url;
    try { url = new URL(String(value || ''), base); } catch (_error) { return null; }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    if (url.port && !['80', '443'].includes(url.port)) return null;
    const host = url.hostname.replace(/^\[|\]$/g, '');
    // A literal IP never reaches lookup(), so it is checked here.
    if (net.isIP(host) && !isPublicAddress(host)) return null;
    return url;
}

function request(url, { accept, limit, truncate, deadline }) {
    return new Promise((resolve, reject) => {
        const client = url.protocol === 'https:' ? https : http;
        const req = client.get(url, {
            agent: false,
            lookup: safeLookup,
            headers: { 'User-Agent': 'LinkPreviewBot/1.0', Accept: accept, 'Accept-Encoding': 'identity', 'Accept-Language': 'tr,en;q=0.8' }
        });
        const timer = setTimeout(() => req.destroy(new Error('Timeout')), Math.max(1, deadline - Date.now()));
        const finish = (fn, value) => { clearTimeout(timer); fn(value); };
        req.on('error', (error) => finish(reject, error));
        req.on('response', (res) => {
            const location = res.headers.location;
            if (res.statusCode >= 300 && res.statusCode < 400 && location) {
                res.destroy();
                return finish(resolve, { redirect: location });
            }
            const type = String(res.headers['content-type'] || '').toLowerCase();
            if (res.statusCode !== 200) {
                res.destroy();
                return finish(reject, new Error(`Status ${res.statusCode}`));
            }
            const chunks = [];
            let size = 0;
            const done = () => finish(resolve, { type, body: Buffer.concat(chunks) });
            res.on('data', (chunk) => {
                size += chunk.length;
                if (size > limit) {
                    res.destroy();
                    if (truncate) return done();
                    return finish(reject, new Error('Too large'));
                }
                chunks.push(chunk);
            });
            res.on('end', done);
            res.on('error', (error) => finish(reject, error));
        });
    });
}

async function safeFetch(target, options) {
    let url = parseTarget(target);
    for (let hop = 0; url && hop < 4; hop += 1) {
        const result = await request(url, options);
        if (!result.redirect) return { ...result, url };
        url = parseTarget(result.redirect, url);
    }
    throw new Error('Address not allowed');
}

function decodeEntities(text) {
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    return String(text || '')
        .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, key) => {
            if (key[0] !== '#') return named[key.toLowerCase()] ?? all;
            const code = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
            return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
        })
        .replace(/\s+/g, ' ')
        .trim();
}

function parseMeta(html) {
    const meta = {};
    for (const [tag] of html.matchAll(/<meta\s[^>]{0,4000}>/gi)) {
        const attrs = {};
        for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
            attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? '';
        }
        const key = String(attrs.property || attrs.name || '').toLowerCase();
        if (key && attrs.content && !meta[key]) meta[key] = decodeEntities(attrs.content);
    }
    const title = html.match(/<title[^>]{0,200}>([^<]{0,1000})/i);
    return {
        title: meta['og:title'] || meta['twitter:title'] || decodeEntities(title?.[1]),
        description: meta['og:description'] || meta['twitter:description'] || meta.description || '',
        siteName: meta['og:site_name'] || '',
        image: meta['og:image:secure_url'] || meta['og:image'] || meta['twitter:image'] || ''
    };
}

// The image is returned inline: members never contact the linked site
// themselves, so posting a link cannot be used to collect their IP addresses.
async function inlineImage(source, base, deadline) {
    const url = parseTarget(source, base);
    if (!url) return null;
    try {
        const result = await safeFetch(url.href, { accept: 'image/*', limit: IMAGE_LIMIT, truncate: false, deadline });
        const type = result.type.split(';')[0].trim();
        if (!/^image\/(png|jpeg|gif|webp)$/.test(type)) return null;
        return `data:${type};base64,${result.body.toString('base64')}`;
    } catch (_error) {
        return null;
    }
}

async function build(url) {
    const deadline = Date.now() + TIMEOUT_MS;
    const page = await safeFetch(url.href, { accept: 'text/html,application/xhtml+xml', limit: HTML_LIMIT, truncate: true, deadline });
    if (!/text\/html|application\/xhtml/.test(page.type)) return null;
    const charset = page.type.match(/charset=["']?([\w-]+)/)?.[1] || 'utf-8';
    let html;
    try { html = new TextDecoder(charset).decode(page.body); } catch (_error) { html = page.body.toString('utf8'); }
    const meta = parseMeta(html);
    if (!meta.title) return null;
    return {
        url: url.href,
        siteName: (meta.siteName || url.hostname.replace(/^www\./, '')).slice(0, 80),
        title: meta.title.slice(0, 200),
        description: meta.description.slice(0, 300),
        image: meta.image ? await inlineImage(meta.image, page.url, deadline) : null
    };
}

// Resolves to the preview, or null when the page has none or cannot be read.
function getLinkPreview(value) {
    const url = parseTarget(value);
    if (!url || url.href.length > 2000) return Promise.resolve(null);
    url.hash = '';
    const hit = cache.get(url.href);
    if (hit && hit.expires > Date.now()) return hit.promise;
    const promise = build(url).catch(() => null);
    cache.delete(url.href);
    cache.set(url.href, { promise, expires: Date.now() + CACHE_MS });
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
    return promise;
}

module.exports = { getLinkPreview, isPublicAddress, parseTarget, parseMeta };
