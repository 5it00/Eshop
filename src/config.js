const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

module.exports = {
  ROOT,
  PORT: Number(process.env.PORT) || 3000,
  BASE_URL: process.env.BASE_URL || `http://localhost:${Number(process.env.PORT) || 3000}`,
  DB_PATH: process.env.DB_PATH || path.join(ROOT, 'data', 'eshop.db'),
  OUTBOX_DIR: process.env.OUTBOX_DIR || path.join(ROOT, 'outbox'),
  PUBLIC_DIR: path.join(ROOT, 'public'),
  SESSION_DAYS: 30,
  PAGE_SIZE: 20,
  LOGIN_MAX_FAILS: 5,
  LOGIN_LOCK_MINUTES: 15,
  RESET_LINK_MINUTES: 60,
  MIN_PASSWORD: 8,
};
