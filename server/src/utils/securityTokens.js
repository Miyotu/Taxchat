const crypto = require('crypto');

const generateToken = (bytes = 32) => {
    return crypto.randomBytes(bytes).toString('hex');
};

const hashToken = (token) => {
    return crypto.createHash('sha256').update(String(token)).digest('hex');
};

const createTokenPair = () => {
    const token = generateToken();
    return { token, hash: hashToken(token) };
};

module.exports = {
    generateToken,
    hashToken,
    createTokenPair
};
