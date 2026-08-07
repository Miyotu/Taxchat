const fs = require('fs');
const path = require('path');

const { redact } = require('./redact');

const pad = (num) => String(num).padStart(2, '0');

const getTimestamp = () => {
    const now = new Date();
    const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const time = `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
    return { date, time, iso: now.toISOString() };
};

const serializeArgs = (args) => {
    return args.map((item) => {
        if (item instanceof Error) {
            return { message: item.message, stack: item.stack, name: item.name };
        }
        if (typeof item === 'object') {
            try {
                return JSON.parse(JSON.stringify(item));
            } catch (error) {
                return String(item);
            }
        }
        return String(item);
    });
};

const logError = (args, context = null) => {
    const { date, time, iso } = getTimestamp();
    const logsRoot = path.join(__dirname, '../../logs');
    const dateDir = path.join(logsRoot, date);
    if (!fs.existsSync(dateDir)) {
        fs.mkdirSync(dateDir, { recursive: true });
    }

    const filename = `${time}_${process.pid}.log`;
    const logPath = path.join(dateDir, filename);

    const payload = {
        timestamp: iso,
        level: 'error',
        message: redact(serializeArgs(args)),
        context: context ? redact(context) : null
    };

    fs.writeFileSync(logPath, JSON.stringify(payload, null, 2), 'utf8');
    return path.relative(path.join(__dirname, '../..'), logPath).replace(/\\/g, '/');
};

module.exports = {
    logError
};
