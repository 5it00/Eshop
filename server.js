const http = require('node:http');
const { PORT, BASE_URL } = require('./src/config');
const { handle } = require('./src/app');
const { seed } = require('./src/seed');
const { db } = require('./src/db');

// Each file registers its own pages.
require('./src/routes/accounts');
require('./src/routes/catalog');
require('./src/routes/checkout');
require('./src/routes/admin');
require('./src/routes/sellers');

for (const line of seed()) console.log(line);

// Clean up expired sessions once an hour.
setInterval(() => db.prepare("DELETE FROM sessions WHERE expires_at < strftime('%Y-%m-%dT%H:%M:%fZ','now')").run(), 3600000).unref();

http.createServer(handle).listen(PORT, () => {
  console.log(`EShop is running at ${BASE_URL}  (press Ctrl+C to stop)`);
});
