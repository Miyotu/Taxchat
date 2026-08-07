const { execFile } = require('child_process');

const scanFile = (filePath) => {
    const enabled = process.env.VIRUS_SCAN_ENABLED === 'true';
    if (!enabled) {
        return Promise.resolve({ status: 'skipped' });
    }

    const command = process.env.VIRUS_SCAN_COMMAND || 'clamscan';
    const rawArgs = process.env.VIRUS_SCAN_ARGS || '--no-summary';
    const args = rawArgs.split(' ').filter(Boolean).concat([filePath]);

    return new Promise((resolve) => {
        execFile(command, args, (error, stdout, stderr) => {
            if (!error) {
                return resolve({ status: 'clean', output: stdout.trim() });
            }
            if (error.code === 1) {
                return resolve({ status: 'infected', output: stdout.trim() || stderr.trim() });
            }
            return resolve({ status: 'error', output: stderr.trim() || stdout.trim(), error: error.message });
        });
    });
};

module.exports = { scanFile };
