const crypto = require('crypto');

const ENCRYPTION_PREFIX = 'enc:';

const parseKeys = () => {
    const raw = process.env.MESSAGE_ENCRYPTION_KEYS || '';
    const entries = raw.split(',').map(s => s.trim()).filter(Boolean);
    const map = {};
    entries.forEach((entry) => {
        const [version, key] = entry.split(':');
        if (version && key) {
            map[version] = key;
        }
    });
    return map;
};

const normalizeKey = (input) => {
    const buf = Buffer.from(input, 'base64');
    if (buf.length === 32) return buf;
    return crypto.createHash('sha256').update(input).digest();
};

const getKeyMap = () => parseKeys();

const isEncryptedMessage = (value) => {
    if (typeof value !== 'string' || !value.startsWith(ENCRYPTION_PREFIX)) return false;
    const parts = value.split(':');
    return parts.length >= 5
        && !!parts[1]
        && !!parts[2]
        && !!parts[3]
        && !!parts.slice(4).join(':');
};

const getActiveEncryptionConfig = () => {
    if (process.env.MESSAGE_ENCRYPTION_ENABLED !== 'true') {
        const error = new Error('Mesaj şifreleme kapalıyken mesaj kaydedilemez');
        error.code = 'MESSAGE_ENCRYPTION_DISABLED';
        throw error;
    }

    const keyMap = getKeyMap();
    const activeVersion = process.env.MESSAGE_ENCRYPTION_ACTIVE || Object.keys(keyMap)[0];
    const keyRaw = keyMap[activeVersion];
    if (!activeVersion || !keyRaw) {
        const error = new Error(
            'Aktif mesaj şifreleme anahtarı yapılandırılmamış.\n' +
            '  MESSAGE_ENCRYPTION_KEYS=v1:<base64-32-byte-key>\n' +
            '  MESSAGE_ENCRYPTION_ACTIVE=v1'
        );
        error.code = 'MESSAGE_ENCRYPTION_KEY_MISSING';
        throw error;
    }
    return { activeVersion, keyRaw };
};

const assertMessageEncryptionReady = () => {
    if (process.env.MESSAGE_ENCRYPTION_ENABLED !== 'true') {
        const error = new Error(
            'Mesaj şifreleme kapalı. Sunucu yalnızca şifreleme açıkken başlar.\n' +
            '  .env (veya SECRETS_FILE) içine ekleyin:\n' +
            '    MESSAGE_ENCRYPTION_ENABLED=true\n' +
            '    MESSAGE_ENCRYPTION_KEYS=v1:<base64-32-byte-anahtar>\n' +
            '    MESSAGE_ENCRYPTION_ACTIVE=v1\n' +
            '  Anahtar üretmek için sunucuda:\n' +
            '    node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"'
        );
        error.code = 'MESSAGE_ENCRYPTION_DISABLED';
        throw error;
    }

    const { activeVersion, keyRaw } = getActiveEncryptionConfig();
    const key = normalizeKey(keyRaw);
    if (key.length !== 32) {
        const error = new Error('Mesaj şifreleme anahtarı AES-256 için geçersiz');
        error.code = 'MESSAGE_ENCRYPTION_KEY_INVALID';
        throw error;
    }
    return { enabled: true, activeVersion };
};

const encryptMessage = (plainText) => {
    if (plainText === null || plainText === undefined) return plainText;
    if (isEncryptedMessage(plainText)) return plainText;

    const { activeVersion, keyRaw } = getActiveEncryptionConfig();

    const key = normalizeKey(keyRaw);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `enc:${activeVersion}:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
};

const decryptMessage = (value) => {
    if (!value || typeof value !== 'string') return value;
    if (!value.startsWith('enc:')) return value;

    const parts = value.split(':');
    if (parts.length < 5) return value;

    const version = parts[1];
    const iv = Buffer.from(parts[2], 'base64');
    const tag = Buffer.from(parts[3], 'base64');
    const ciphertext = Buffer.from(parts.slice(4).join(':'), 'base64');

    const keyMap = getKeyMap();
    const keyRaw = keyMap[version];
    if (!keyRaw) return value;

    try {
        const key = normalizeKey(keyRaw);
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
        decipher.setAuthTag(tag);
        const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
        return decrypted.toString('utf8');
    } catch (error) {
        return value;
    }
};

module.exports = {
    encryptMessage,
    decryptMessage,
    isEncryptedMessage,
    assertMessageEncryptionReady
};
