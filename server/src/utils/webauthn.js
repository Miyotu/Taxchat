const {
    generateRegistrationOptions,
    generateAuthenticationOptions,
    verifyRegistrationResponse,
    verifyAuthenticationResponse
} = require('@simplewebauthn/server');

const resolveOrigin = () => {
    const origin = process.env.WEBAUTHN_ORIGIN || process.env.CLIENT_URL;
    if (origin) return origin;
    const host = process.env.WEBAUTHN_RP_ID || 'aethrowire.com';
    return `https://${host}`;
};

const origin = resolveOrigin();

const resolveRpId = () => {
    if (process.env.WEBAUTHN_RP_ID) return process.env.WEBAUTHN_RP_ID;
    try {
        const parsed = new URL(origin);
        return parsed.hostname || 'aethrowire.com';
    } catch (error) {
        return 'aethrowire.com';
    }
};

const rpID = resolveRpId();
const rpName = process.env.WEBAUTHN_RP_NAME || 'AethroWire';
const timeout = parseInt(process.env.WEBAUTHN_TIMEOUT_MS || '60000', 10);

const base64urlToBuffer = (value) => {
    const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
    return Buffer.from(normalized, 'base64');
};

const bufferToBase64url = (buffer) => {
    return Buffer.from(buffer)
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
};

const buildRegistrationOptions = (user, credentials = []) => {
    const excludeCredentials = credentials.map((cred) => ({
        id: base64urlToBuffer(cred.credential_id),
        type: 'public-key',
        transports: cred.transports ? JSON.parse(cred.transports) : undefined
    }));

    return generateRegistrationOptions({
        rpName,
        rpID,
        userID: String(user.id),
        userName: user.email,
        userDisplayName: user.display_name || user.username,
        timeout,
        attestationType: 'none',
        authenticatorSelection: {
            userVerification: 'preferred'
        },
        excludeCredentials
    });
};

const buildAuthenticationOptions = (credentials = []) => {
    const allowCredentials = credentials.map((cred) => ({
        id: base64urlToBuffer(cred.credential_id),
        type: 'public-key',
        transports: cred.transports ? JSON.parse(cred.transports) : undefined
    }));

    return generateAuthenticationOptions({
        rpID,
        timeout,
        userVerification: 'preferred',
        allowCredentials
    });
};

const verifyRegistration = async ({ response, expectedChallenge }) => {
    return verifyRegistrationResponse({
        response,
        expectedChallenge,
        expectedOrigin: origin,
        expectedRPID: rpID
    });
};

const verifyAuthentication = async ({ response, expectedChallenge, authenticator }) => {
    return verifyAuthenticationResponse({
        response,
        expectedChallenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        authenticator
    });
};

module.exports = {
    rpID,
    rpName,
    origin,
    timeout,
    base64urlToBuffer,
    bufferToBase64url,
    buildRegistrationOptions,
    buildAuthenticationOptions,
    verifyRegistration,
    verifyAuthentication
};
