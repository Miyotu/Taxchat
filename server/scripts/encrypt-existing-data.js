/*
 * One-time migration: encrypt existing plaintext sensitive fields.
 *
 * Encrypts:
 *   - messages.content
 *   - messages.deleted_content
 *   - message_edits.old_content
 *   - message_edits.new_content
 *   - users.two_factor_secret
 *
 * Idempotent: rows whose value already starts with "enc:" are skipped.
 *
 * Usage:
 *   node scripts/encrypt-existing-data.js            # dry-run (no changes)
 *   node scripts/encrypt-existing-data.js --apply    # actually update DB
 *
 * REQUIRES:
 *   MESSAGE_ENCRYPTION_ENABLED=true
 *   MESSAGE_ENCRYPTION_KEYS=v1:<base64key>
 *   MESSAGE_ENCRYPTION_ACTIVE=v1
 *
 * WARNING: If encryption keys are lost, encrypted data CANNOT be recovered.
 * Take a database backup (mysqldump) BEFORE running with --apply.
 */

require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });

const mysql = require('mysql2/promise');
const {
    encryptMessage,
    decryptMessage,
    isEncryptedMessage,
    assertMessageEncryptionReady
} = require('../src/utils/messageEncryption');

const APPLY = process.argv.includes('--apply');
const BATCH = 200;

const isEncrypted = isEncryptedMessage;

const ensureEncryptionConfigured = () => {
    if (process.env.MESSAGE_ENCRYPTION_ENABLED !== 'true') {
        throw new Error('MESSAGE_ENCRYPTION_ENABLED is not "true" in env. Aborting.');
    }
    assertMessageEncryptionReady();
    const probe = encryptMessage('__probe__');
    if (!isEncrypted(probe) || decryptMessage(probe) !== '__probe__') {
        throw new Error('Encryption round-trip failed. Check MESSAGE_ENCRYPTION_* env vars.');
    }
};

let conn;

const encryptTableColumn = async ({ table, idColumn, column }) => {
    const whereClause = `WHERE \`${column}\` IS NOT NULL AND \`${column}\` NOT LIKE 'enc:%'`;
    const [countRows] = await conn.query(
        `SELECT COUNT(*) AS c FROM \`${table}\` ${whereClause}`
    );
    const total = Number(countRows[0].c);
    console.log(`  ${table}.${column}: ${total} plaintext row(s) to encrypt`);
    if (total === 0) return { table, column, total: 0, updated: 0 };

    let updated = 0;
    let lastId = 0;
    while (true) {
        const [rows] = await conn.query(
            `SELECT \`${idColumn}\` AS id, \`${column}\` AS val
             FROM \`${table}\`
             ${whereClause} AND \`${idColumn}\` > ?
             ORDER BY \`${idColumn}\` ASC
             LIMIT ?`,
            [lastId, BATCH]
        );
        if (!rows.length) break;

        for (const row of rows) {
            if (row.val == null) { lastId = row.id; continue; }
            if (isEncrypted(row.val)) { lastId = row.id; continue; }
            const encrypted = encryptMessage(String(row.val));
            if (!isEncrypted(encrypted)) {
                console.warn(`  ! skipped ${table}.${idColumn}=${row.id} (encrypt returned plaintext; key missing?)`);
                lastId = row.id;
                continue;
            }
            if (APPLY) {
                await conn.query(
                    `UPDATE \`${table}\` SET \`${column}\` = ? WHERE \`${idColumn}\` = ?`,
                    [encrypted, row.id]
                );
            }
            updated += 1;
            lastId = row.id;
        }
        process.stdout.write(`    ...processed ${updated}/${total}\r`);
    }
    console.log(`    done: ${updated}/${total} ${APPLY ? 'updated' : '(dry-run, no writes)'}`);
    return { table, column, total, updated };
};

(async () => {
    try {
        console.log(`=== encrypt-existing-data ${APPLY ? '(APPLY)' : '(DRY-RUN)'} ===`);
        ensureEncryptionConfigured();

        conn = await mysql.createConnection({
            host: process.env.DB_HOST || 'localhost',
            port: Number(process.env.DB_PORT || 3306),
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || '',
            database: process.env.DB_NAME || 'flexchat',
            multipleStatements: false
        });
        console.log('DB connected.');

        const targets = [
            { table: 'messages',      idColumn: 'id', column: 'content' },
            { table: 'messages',      idColumn: 'id', column: 'deleted_content' },
            { table: 'message_edits', idColumn: 'id', column: 'old_content' },
            { table: 'message_edits', idColumn: 'id', column: 'new_content' },
            { table: 'users',         idColumn: 'id', column: 'two_factor_secret' }
        ];

        const summary = [];
        for (const t of targets) {
            try {
                summary.push(await encryptTableColumn(t));
            } catch (err) {
                const msg = (err && (err.sqlMessage || err.message)) || '';
                if (/doesn't exist|Unknown column|no such table/i.test(msg)) {
                    console.warn(`  skip ${t.table}.${t.column}: ${msg}`);
                    summary.push({ ...t, total: 0, updated: 0, skipped: true });
                } else {
                    throw err;
                }
            }
        }

        console.log('\n=== Summary ===');
        for (const s of summary) {
            console.log(`  ${s.table}.${s.column}: ${s.updated}/${s.total}${s.skipped ? ' [skipped]' : ''}`);
        }
        console.log(APPLY ? '\nApplied.' : '\nDry-run complete. Re-run with --apply to write changes.');
        await conn.end();
        process.exit(0);
    } catch (err) {
        console.error('Migration failed:', err.message);
        if (err.stack) console.error(err.stack);
        try { if (conn) await conn.end(); } catch (_) {}
        process.exit(1);
    }
})();
