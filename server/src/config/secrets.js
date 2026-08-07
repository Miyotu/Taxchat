const fs = require('fs');
const path = require('path');

const loadSecrets = () => {
    const secretsFile = process.env.SECRETS_FILE;
    if (!secretsFile) return;

    const resolved = path.isAbsolute(secretsFile)
        ? secretsFile
        : path.join(process.cwd(), secretsFile);

    if (!fs.existsSync(resolved)) {
        console.warn(`Secrets file not found: ${resolved}`);
        return;
    }

    try {
        const raw = fs.readFileSync(resolved, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
            Object.entries(parsed).forEach(([key, value]) => {
                if (process.env[key] === undefined && value !== undefined) {
                    process.env[key] = String(value);
                }
            });
        }
    } catch (error) {
        console.warn('Failed to load secrets file:', error.message);
    }
};

module.exports = { loadSecrets };
