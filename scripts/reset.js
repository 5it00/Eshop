// Deletes the local database and the email outbox so the store starts fresh.
// The next "npm start" creates a new admin account and sample products.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
for (const target of [path.join(root, 'data'), path.join(root, 'outbox')]) {
  fs.rmSync(target, { recursive: true, force: true });
  console.log(`Removed ${path.relative(root, target)}/`);
}
console.log('Done. Run "npm start" to begin again with a fresh store.');
