const fs = require('node:fs');
const path = require('node:path');
const { db, VISIBLE } = require('./db');
const { PUBLIC_DIR, SESSION_DAYS, BASE_URL, UPLOAD_DIR } = require('./config');
const SECURE_COOKIE = BASE_URL.startsWith('https://') ? '; Secure' : '';
const { randomToken, sha256, safeEqual } = require('./security');
const { layout, h } = require('./views');

const routes = [];
function route(method, pattern, handler) {
  const keys = [];
  const regex = new RegExp(
    '^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$'
  );
  routes.push({ method, regex, keys, handler });
}

const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; style-src 'self'; form-action 'self'; frame-ancestors 'none'",
};

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

// Reads a multipart/form-data body (forms with file uploads) without any library.
function parseMultipart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '');
  if (!m) throw Object.assign(new Error('Bad upload'), { status: 400 });
  const boundary = Buffer.from(`--${m[1] || m[2]}`);
  const fields = new URLSearchParams();
  const files = [];
  let pos = buf.indexOf(boundary);
  while (pos !== -1) {
    const start = pos + boundary.length;
    if (buf.slice(start, start + 2).toString() === '--') break;
    const headerEnd = buf.indexOf('\r\n\r\n', start);
    if (headerEnd === -1) break;
    const headers = buf.slice(start + 2, headerEnd).toString('utf8');
    const next = buf.indexOf(boundary, headerEnd);
    if (next === -1) break;
    const data = buf.slice(headerEnd + 4, next - 2);
    const name = (/name="([^"]*)"/i.exec(headers) || [])[1];
    const filename = (/filename="([^"]*)"/i.exec(headers) || [])[1];
    if (name !== undefined) {
      if (filename !== undefined) {
        if (filename !== '' || data.length) files.push({ field: name, filename: filename.split(/[\\/]/).pop(), data });
      } else {
        fields.append(name, data.toString('utf8'));
      }
    }
    pos = next;
  }
  return { fields, files };
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Body too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  let file;
  const up = /^\/uploads\/([a-f0-9]{32}\.(?:jpg|png|webp|gif))$/.exec(pathname);
  if (up) {
    file = path.join(UPLOAD_DIR, up[1]);
  } else {
    file = path.normalize(path.join(PUBLIC_DIR, decodeURIComponent(pathname)));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) return false;
  }
  let stat;
  try { stat = fs.statSync(file); } catch { return false; }
  if (!stat.isFile()) return false;
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': 'public, max-age=300',
  });
  if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).pipe(res);
  return true;
}

const expiresAt = () => new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();

function createSession(userId) {
  const token = randomToken();
  const info = db.prepare('INSERT INTO sessions (token_hash, user_id, csrf, expires_at) VALUES (?, ?, ?, ?)')
    .run(sha256(token), userId, randomToken(24), expiresAt());
  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(info.lastInsertRowid);
  return { token, session };
}

function sessionCookie(token) {
  return `sid=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${SECURE_COOKIE}`;
}

function loadSession(cookies) {
  const token = cookies.sid;
  if (token) {
    const s = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(sha256(token));
    if (s && s.expires_at > new Date().toISOString()) return { session: s, token, isNew: false };
    if (s) db.prepare('DELETE FROM sessions WHERE id = ?').run(s.id);
  }
  const created = createSession(null);
  return { ...created, isNew: true };
}

function makeContext(req, res, url) {
  const cookies = parseCookies(req.headers.cookie);
  const { session, token, isNew } = loadSession(cookies);
  const ctx = {
    req, res, url,
    query: url.searchParams,
    params: {},
    body: {},
    session,
    user: session.user_id ? db.prepare('SELECT id, name, email, phone, role, created_at FROM users WHERE id = ?').get(session.user_id) : null,
    setCookies: isNew ? [sessionCookie(token)] : [],
  };

  let sellerRow;
  ctx.seller = () => {
    if (sellerRow === undefined) sellerRow = ctx.user ? db.prepare('SELECT * FROM sellers WHERE user_id = ?').get(ctx.user.id) || null : null;
    return sellerRow;
  };
  ctx.sellerStatus = () => (ctx.seller() ? ctx.seller().status : null);
  ctx.cartKey = () => (ctx.user ? `u:${ctx.user.id}` : `s:${ctx.session.id}`);
  ctx.cartCount = () => {
    const row = db.prepare(`SELECT COALESCE(SUM(ci.qty), 0) AS n FROM cart_items ci JOIN products p ON p.id = ci.product_id
      WHERE ci.cart_key = ? AND ${VISIBLE} AND p.stock > 0`).get(ctx.cartKey());
    return row.n;
  };
  ctx.flash = (type, message) => {
    const list = JSON.parse(db.prepare('SELECT flash FROM sessions WHERE id = ?').get(ctx.session.id)?.flash || '[]');
    list.push({ type, message });
    db.prepare('UPDATE sessions SET flash = ? WHERE id = ?').run(JSON.stringify(list), ctx.session.id);
  };
  ctx.takeFlash = () => {
    const row = db.prepare('SELECT flash FROM sessions WHERE id = ?').get(ctx.session.id);
    const list = JSON.parse(row?.flash || '[]');
    if (list.length) db.prepare("UPDATE sessions SET flash = '[]' WHERE id = ?").run(ctx.session.id);
    return list;
  };
  ctx.send = (status, html, headers = {}) => {
    const outHeaders = { ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers };
    if (ctx.setCookies.length) outHeaders['Set-Cookie'] = ctx.setCookies;
    res.writeHead(status, outHeaders);
    res.end(html);
  };
  ctx.render = (title, body, opts = {}) => ctx.send(opts.status || 200, layout(ctx, { title, body, admin: opts.admin, seller: opts.seller }));
  ctx.redirect = (location) => ctx.send(303, '', { Location: location });
  // Switch this browser to a fresh session (used at login, so an old session id can't be reused).
  ctx.startSession = (userId) => {
    const created = createSession(userId);
    ctx.session = created.session;
    ctx.setCookies = [sessionCookie(created.token)];
    sellerRow = undefined;
    ctx.user = userId ? db.prepare('SELECT id, name, email, phone, role, created_at FROM users WHERE id = ?').get(userId) : null;
  };
  return ctx;
}

function notFound(ctx, message = 'Page not found') {
  ctx.render('Not found', `<h1>${h(message)}</h1><p><a href="/">Back to the store</a></p>`, { status: 404 });
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (serveStatic(req, res, url.pathname)) return;

  const ctx = makeContext(req, res, url);
  try {
    ctx.files = [];
    if (req.method === 'POST') {
      const type = req.headers['content-type'] || '';
      let form;
      if (type.startsWith('multipart/form-data')) {
        const parsed = parseMultipart(await readBody(req, 12 * 1024 * 1024), type);
        form = parsed.fields;
        ctx.files = parsed.files;
      } else {
        form = new URLSearchParams((await readBody(req)).toString('utf8'));
      }
      ctx.form = form;
      for (const [k, v] of form) ctx.body[k] = v;
      if (!ctx.body._csrf || !safeEqual(ctx.body._csrf, ctx.session.csrf)) {
        return ctx.render('Session expired', '<h1>Your session expired</h1><p>Please go back, reload the page and try again.</p>', { status: 403 });
      }
    }

    // Every /admin page requires an admin account.
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
      if (!ctx.user) return ctx.redirect(`/login?next=${encodeURIComponent(url.pathname)}`);
      if (ctx.user.role !== 'admin') {
        return ctx.render('Access denied', '<h1>Access denied</h1><p>This area is for store staff only.</p>', { status: 403 });
      }
    }

    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = r.regex.exec(url.pathname);
      if (!m) continue;
      r.keys.forEach((k, i) => { ctx.params[k] = decodeURIComponent(m[i + 1]); });
      return await r.handler(ctx);
    }
    return notFound(ctx);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) {
      ctx.render('Error', '<h1>Something went wrong</h1><p>Please try again.</p>', { status: err.status || 500 });
    }
  }
}

function requireLogin(ctx) {
  if (ctx.user) return true;
  ctx.redirect(`/login?next=${encodeURIComponent(ctx.url.pathname + ctx.url.search)}`);
  return false;
}

module.exports = { route, handle, notFound, requireLogin };
