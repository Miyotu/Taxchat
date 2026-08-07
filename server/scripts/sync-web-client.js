const fs = require('fs');
const path = require('path');

const serverRoot = path.resolve(__dirname, '..');
const sourceClientRoot = path.resolve(serverRoot, '../client');
const publicRoot = path.resolve(serverRoot, 'public');
const targetClientRoot = path.resolve(publicRoot, 'client');

const mappings = [
    ['assets', 'assets'],
    ['src/web', 'src/web'],
    ['src/pages', 'src/pages'],
    ['src/css', 'src/css'],
    ['src/js', 'src/js']
];

function assertInsidePublic(targetPath) {
    const resolved = path.resolve(targetPath);
    if (resolved !== publicRoot && !resolved.startsWith(`${publicRoot}${path.sep}`)) {
        throw new Error(`Refusing to write outside server/public: ${resolved}`);
    }
}

function replaceDirectory(sourcePath, targetPath) {
    if (!fs.existsSync(sourcePath)) {
        throw new Error(`Web client source is missing: ${sourcePath}`);
    }

    assertInsidePublic(targetPath);
    fs.rmSync(targetPath, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.cpSync(sourcePath, targetPath, { recursive: true, force: true });
}

if (!fs.existsSync(path.join(sourceClientRoot, 'src/web/site.html'))) {
    throw new Error(`Client source was not found at ${sourceClientRoot}`);
}

for (const [source, target] of mappings) {
    replaceDirectory(
        path.join(sourceClientRoot, source),
        path.join(targetClientRoot, target)
    );
}

const sourceDist = path.join(sourceClientRoot, 'dist');
const targetDownloads = path.join(publicRoot, 'downloads');
if (fs.existsSync(sourceDist)) {
    const latestInstaller = fs.readdirSync(sourceDist)
        .filter((file) => /^AethroWire Setup .+\.exe$/i.test(file))
        .map((file) => ({
            file,
            modifiedAt: fs.statSync(path.join(sourceDist, file)).mtimeMs
        }))
        .sort((left, right) => right.modifiedAt - left.modifiedAt)[0];

    if (latestInstaller) {
        assertInsidePublic(targetDownloads);
        fs.mkdirSync(targetDownloads, { recursive: true });
        for (const file of fs.readdirSync(targetDownloads)) {
            if (/^AethroWire Setup .+\.exe$/i.test(file)) {
                fs.rmSync(path.join(targetDownloads, file), { force: true });
            }
        }
        fs.copyFileSync(
            path.join(sourceDist, latestInstaller.file),
            path.join(targetDownloads, latestInstaller.file)
        );
    }
}

const requiredFiles = [
    'src/web/site.html',
    'src/web/site.css',
    'src/web/site.js',
    'src/pages/login.html',
    'src/pages/main.html',
    'src/js/web-bridge.js',
    'assets/icons/icon.svg'
];

for (const file of requiredFiles) {
    const target = path.join(targetClientRoot, file);
    if (!fs.existsSync(target)) {
        throw new Error(`Generated web package is incomplete: ${target}`);
    }
}

console.log(`Web client packaged in ${targetClientRoot}`);
