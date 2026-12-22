import fs from 'node:fs';
import path from 'node:path';

const projectRoot = process.cwd();
const sourceDir = path.join(projectRoot, 'public', 'content');
const configured = String(process.env.TINCAN_STORAGE_DIR || '').trim();
const destinationDir = path.resolve(configured || path.join(projectRoot, 'storage', 'tincan'));
const apply = process.argv.includes('--apply');

if (!fs.existsSync(sourceDir)) {
    console.log(`No legacy TinCan storage found at ${sourceDir}.`);
    process.exit(0);
}

const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
if (entries.length === 0) {
    console.log(`No legacy TinCan packages found at ${sourceDir}.`);
    process.exit(0);
}

console.log(`${apply ? 'Moving' : 'Would move'} ${entries.length} item(s) from ${sourceDir} to ${destinationDir}:`);
for (const entry of entries) {
    const target = path.join(destinationDir, entry.name);
    if (fs.existsSync(target)) {
        throw new Error(`Refusing to overwrite existing destination: ${target}`);
    }
    console.log(`- ${entry.name}`);
}

if (!apply) {
    console.log('Dry run only. Re-run with --apply after backup verification.');
    process.exit(0);
}

fs.mkdirSync(destinationDir, { recursive: true });
for (const entry of entries) {
    fs.renameSync(path.join(sourceDir, entry.name), path.join(destinationDir, entry.name));
}
console.log('Migration complete. Keep the old empty public/content directory out of deployments.');
