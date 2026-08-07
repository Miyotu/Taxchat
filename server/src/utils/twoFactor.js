const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const speakeasy = require('speakeasy');
const qrcode = require('qrcode');
const { encryptMessage, decryptMessage } = require('./messageEncryption');

const ISSUER = process.env.TWO_FACTOR_ISSUER || 'AethroWire';
const DEFAULT_BACKUP_COUNT = 8;

const encryptSecret = (plainSecret) => {
    if (!plainSecret) return plainSecret;
    return encryptMessage(plainSecret);
};

const decryptSecret = (storedSecret) => {
    if (!storedSecret) return storedSecret;
    if (typeof storedSecret !== 'string') return storedSecret;
    if (!storedSecret.startsWith('enc:')) return storedSecret;
    return decryptMessage(storedSecret);
};

const normalizeBackupCodes = (value) => {
    if (!value) return [];
    if (Array.isArray(value)) return value;
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
        return [];
    }
};

const generateBackupCodes = (count = DEFAULT_BACKUP_COUNT) => {
    const codes = [];
    for (let i = 0; i < count; i += 1) {
        const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
        codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
    }
    return codes;
};

const hashBackupCodes = async (codes) => {
    const hashes = [];
    for (const code of codes) {
        hashes.push(await bcrypt.hash(code, 10));
    }
    return hashes;
};

const verifyBackupCode = async (code, storedCodes) => {
    const codes = normalizeBackupCodes(storedCodes);
    for (let i = 0; i < codes.length; i += 1) {
        if (await bcrypt.compare(code, codes[i])) {
            const remaining = codes.filter((_, index) => index !== i);
            return { valid: true, remaining };
        }
    }
    return { valid: false, remaining: codes };
};

const generateTwoFactorSecret = async (user) => {
    const label = user.email ? `${ISSUER}:${user.email}` : `${ISSUER}:${user.username}`;
    const secret = speakeasy.generateSecret({
        name: label,
        issuer: ISSUER,
        length: 20
    });
    const qrDataUrl = await qrcode.toDataURL(secret.otpauth_url);
    return {
        secret: secret.base32,
        secretForStorage: encryptSecret(secret.base32),
        otpauthUrl: secret.otpauth_url,
        qrDataUrl
    };
};

const verifyTotp = (secret, token) => {
    if (!secret || !token) return false;
    const plainSecret = decryptSecret(secret);
    if (!plainSecret) return false;
    return speakeasy.totp.verify({
        secret: plainSecret,
        encoding: 'base32',
        token: String(token).trim(),
        window: 1
    });
};

module.exports = {
    generateBackupCodes,
    hashBackupCodes,
    verifyBackupCode,
    generateTwoFactorSecret,
    verifyTotp,
    encryptSecret,
    decryptSecret
};
