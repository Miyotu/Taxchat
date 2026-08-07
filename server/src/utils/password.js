function validatePasswordStrength(password) {
    const value = String(password || '');
    if (value.length < 8) {
        return { valid: false, message: 'Şifre en az 8 karakter olmalı' };
    }

    const hasLower = /[a-z]/.test(value);
    const hasUpper = /[A-Z]/.test(value);
    const hasDigit = /[0-9]/.test(value);
    const hasSymbol = /[^A-Za-z0-9]/.test(value);
    const categories = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;

    if (categories < 3) {
        return {
            valid: false,
            message: 'Şifre en az üç farklı karakter türü içermeli (büyük, küçük, rakam, sembol)'
        };
    }

    return { valid: true };
}

module.exports = {
    validatePasswordStrength
};
