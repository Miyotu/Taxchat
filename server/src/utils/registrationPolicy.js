const MIN_REGISTRATION_AGE = Math.max(16, parseInt(process.env.MIN_REGISTRATION_AGE || '16', 10));

const BUILTIN_DISPOSABLE_DOMAINS = new Set([
    '10minutemail.com',
    '10minutemail.net',
    '20minutemail.com',
    'burner.kiwi',
    'dispostable.com',
    'emailondeck.com',
    'fakeinbox.com',
    'fakemail.net',
    'getnada.com',
    'grr.la',
    'guerrillamail.biz',
    'guerrillamail.com',
    'guerrillamail.de',
    'guerrillamail.info',
    'guerrillamail.net',
    'guerrillamail.org',
    'guerrillamailblock.com',
    'inboxkitten.com',
    'maildrop.cc',
    'mailinator.com',
    'mailnesia.com',
    'mintemail.com',
    'mohmal.com',
    'mytemp.email',
    'nada.ltd',
    'pokemail.net',
    'sharklasers.com',
    'spam4.me',
    'temp-mail.io',
    'temp-mail.org',
    'tempail.com',
    'tempmail.com',
    'tempmail.net',
    'tempmailo.com',
    'throwawaymail.com',
    'trashmail.com',
    'trashmail.net',
    'yopmail.com',
    'yopmail.fr',
    'yopmail.net'
]);

const configuredDomains = String(process.env.DISPOSABLE_EMAIL_DOMAINS || '')
    .split(',')
    .map((domain) => domain.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);

const DISPOSABLE_DOMAINS = new Set([...BUILTIN_DISPOSABLE_DOMAINS, ...configuredDomains]);
const DISPOSABLE_LABEL_PATTERN = /(^|[.-])(10minute|20minute|burner|disposable|fakeinbox|fakemail|guerrilla|mailinator|mailnesia|mohmal|temp-?mail|temporarymail|throwaway|trashmail|yopmail)([.-]|$)/i;

function normalizeBirthDate(value) {
    const raw = String(value || '').trim();
    const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));

    if (
        date.getUTCFullYear() !== year
        || date.getUTCMonth() !== month - 1
        || date.getUTCDate() !== day
    ) {
        return null;
    }

    return raw;
}

function getAgeFromBirthDate(value, now = new Date()) {
    const normalized = normalizeBirthDate(value);
    if (!normalized) return null;

    const [year, month, day] = normalized.split('-').map(Number);
    const currentYear = now.getUTCFullYear();
    const currentMonth = now.getUTCMonth() + 1;
    const currentDay = now.getUTCDate();
    let age = currentYear - year;
    if (currentMonth < month || (currentMonth === month && currentDay < day)) age -= 1;
    return age;
}

function validateBirthDate(value, now = new Date()) {
    const normalized = normalizeBirthDate(value);
    if (!normalized) {
        return { valid: false, underage: false, message: 'Geçerli bir doğum tarihi giriniz' };
    }

    const age = getAgeFromBirthDate(normalized, now);
    if (age === null || age < 0 || age > 120) {
        return { valid: false, underage: false, message: 'Geçerli bir doğum tarihi giriniz' };
    }
    if (age < MIN_REGISTRATION_AGE) {
        return {
            valid: false,
            underage: true,
            age,
            message: `AethroWire hesabı oluşturmak için en az ${MIN_REGISTRATION_AGE} yaşında olmalısınız`
        };
    }
    return { valid: true, underage: false, age, normalized };
}

function getEmailDomain(email) {
    const normalized = String(email || '').trim().toLowerCase();
    const separator = normalized.lastIndexOf('@');
    return separator > 0 ? normalized.slice(separator + 1).replace(/\.+$/, '') : '';
}

function isDisposableEmail(email) {
    const domain = getEmailDomain(email);
    if (!domain) return false;
    if (DISPOSABLE_LABEL_PATTERN.test(domain)) return true;
    return Array.from(DISPOSABLE_DOMAINS).some(
        (blockedDomain) => domain === blockedDomain || domain.endsWith(`.${blockedDomain}`)
    );
}

module.exports = {
    MIN_REGISTRATION_AGE,
    normalizeBirthDate,
    getAgeFromBirthDate,
    validateBirthDate,
    getEmailDomain,
    isDisposableEmail
};
