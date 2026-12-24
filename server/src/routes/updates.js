// Updates live in the GitHub releases. Apps from 0.2.27 on ask GitHub themselves;
// older ones still ask this address and are sent there.
const express = require('express');
const router = express.Router();

const RELEASES = 'https://github.com/Miyotu/Taxchat/releases';

const notFound = (res, message) => res.status(404).json({ success: false, message });

router.get(['/latest.yml', '/latest-win.yml'], (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.redirect(302, `${RELEASES}/latest/download/latest.yml`);
});

// The version of the newest release, read from the address GitHub forwards to.
router.get('/api/version', async (_req, res) => {
    try {
        const response = await fetch(`${RELEASES}/latest`, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(8000) });
        const version = response.headers.get('location')?.match(/\/tag\/v([\w.-]+)$/)?.[1];
        if (!version) throw new Error(`GitHub answered ${response.status}`);
        res.json({ success: true, data: { version } });
    } catch (error) {
        console.error('Version info error:', error.message);
        res.status(502).json({ success: false, message: 'Sürüm bilgisi alınamadı' });
    }
});

// AethroWire-Setup-1.2.3.exe and its .blockmap belong to release v1.2.3.
router.get('/:filename', (req, res) => {
    const match = req.params.filename.match(/^AethroWire[ -]Setup[ -](\d+\.\d+\.\d+)\.exe(\.blockmap)?$/);
    if (!match) return notFound(res, 'Dosya bulunamadı');
    res.redirect(302, `${RELEASES}/download/v${match[1]}/AethroWire-Setup-${match[1]}.exe${match[2] || ''}`);
});

module.exports = router;
