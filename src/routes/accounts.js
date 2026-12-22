// Epic KAN-4 Customer Accounts: KAN-5 sign up, KAN-6 log in, KAN-7 log out,
// KAN-8 reset password, KAN-9 profile, KAN-10 addresses, KAN-11 change password.
const { db } = require('../db');
const { route, requireLogin, notFound } = require('../app');
const { h, csrfField, errorsBox } = require('../views');
const { hashPassword, verifyPassword, randomToken, sha256 } = require('../security');
const { str, isEmail, normalizePhone, isPhone, passwordProblem, validateAddress } = require('../validate');
const { mergeCarts } = require('../cart');
const { sendMail } = require('../mailer');
const { BASE_URL, LOGIN_MAX_FAILS, LOGIN_LOCK_MINUTES, RESET_LINK_MINUTES, MIN_PASSWORD } = require('../config');

const safeNext = (v) => (typeof v === 'string' && v.startsWith('/') && !v.startsWith('//') && !v.startsWith('/\\') ? v : '/account');
const passwordRules = `<p class="hint" id="pw-rules">Password rules: at least ${MIN_PASSWORD} characters.</p>`;

function logIn(ctx, userId) {
  const guestKey = `s:${ctx.session.id}`;
  const oldSessionId = ctx.session.id;
  ctx.startSession(userId);
  mergeCarts(guestKey, `u:${userId}`);
  db.prepare('DELETE FROM sessions WHERE id = ?').run(oldSessionId);
}

// ---------- KAN-5 Sign up ----------
function signupPage(ctx, { errors = [], values = {} } = {}) {
  ctx.render('Sign up', `
<h1>Create your account</h1>
${errorsBox(errors)}
<form method="post" action="/signup" class="card form" novalidate>
  ${csrfField(ctx)}
  <label>Full name <input name="name" value="${h(values.name)}" required maxlength="100" autocomplete="name"></label>
  <label>Email <input type="email" name="email" value="${h(values.email)}" required autocomplete="email"></label>
  <label>Password <input type="password" name="password" required minlength="${MIN_PASSWORD}" autocomplete="new-password" aria-describedby="pw-rules"></label>
  ${passwordRules}
  <button type="submit" class="btn">Create account</button>
  <p>Already have an account? <a href="/login">Log in</a></p>
</form>`, { status: errors.length ? 400 : 200 });
}

route('GET', '/signup', (ctx) => (ctx.user ? ctx.redirect('/account') : signupPage(ctx)));
route('POST', '/signup', (ctx) => {
  const name = str(ctx.body.name);
  const email = str(ctx.body.email).toLowerCase();
  const password = ctx.body.password || '';
  const errors = [];
  if (!name) errors.push('Please enter your name.');
  if (name.length > 100) errors.push('Name is too long.');
  if (!isEmail(email)) errors.push('Please enter a valid email address.');
  const pwProblem = passwordProblem(password);
  if (pwProblem) errors.push(pwProblem);
  if (!errors.length && db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
    errors.push('This email is already registered.');
  }
  if (errors.length) return signupPage(ctx, { errors, values: { name, email } });
  // Role is always "customer" here: the form can never create an admin.
  const info = db.prepare("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'customer')")
    .run(name, email, hashPassword(password));
  logIn(ctx, Number(info.lastInsertRowid));
  ctx.flash('success', `Welcome, ${name}! Your account is ready.`);
  ctx.redirect('/account');
});

// ---------- KAN-6 Log in ----------
function loginPage(ctx, { errors = [], email = '', next = '' } = {}) {
  ctx.render('Log in', `
<h1>Log in</h1>
${errorsBox(errors)}
<form method="post" action="/login" class="card form" novalidate>
  ${csrfField(ctx)}
  <input type="hidden" name="next" value="${h(next)}">
  <label>Email <input type="email" name="email" value="${h(email)}" required autocomplete="email"></label>
  <label>Password <input type="password" name="password" required autocomplete="current-password"></label>
  <button type="submit" class="btn">Log in</button>
  <p><a href="/forgot-password">Forgot your password?</a></p>
  <p>New here? <a href="/signup">Create an account</a></p>
</form>`, { status: errors.length ? 400 : 200 });
}

route('GET', '/login', (ctx) => (ctx.user ? ctx.redirect(safeNext(ctx.query.get('next'))) : loginPage(ctx, { next: ctx.query.get('next') || '' })));
route('POST', '/login', (ctx) => {
  const email = str(ctx.body.email).toLowerCase();
  const password = ctx.body.password || '';
  const next = ctx.body.next || '';
  const now = new Date();
  const attempt = db.prepare('SELECT * FROM login_attempts WHERE email = ?').get(email);
  if (attempt && attempt.locked_until && attempt.locked_until > now.toISOString()) {
    const mins = Math.ceil((new Date(attempt.locked_until) - now) / 60000);
    return loginPage(ctx, { errors: [`Too many failed attempts. Logging in is paused. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`], email, next });
  }
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !verifyPassword(password, user.password_hash)) {
    const fails = (attempt && (!attempt.locked_until || attempt.locked_until <= now.toISOString()) ? attempt.fail_count : 0) + 1;
    const lockedUntil = fails >= LOGIN_MAX_FAILS ? new Date(now.getTime() + LOGIN_LOCK_MINUTES * 60000).toISOString() : null;
    db.prepare(`INSERT INTO login_attempts (email, fail_count, locked_until) VALUES (?, ?, ?)
      ON CONFLICT(email) DO UPDATE SET fail_count = excluded.fail_count, locked_until = excluded.locked_until`)
      .run(email, lockedUntil ? 0 : fails, lockedUntil);
    return loginPage(ctx, { errors: ['Email or password is incorrect.'], email, next });
  }
  db.prepare('DELETE FROM login_attempts WHERE email = ?').run(email);
  logIn(ctx, user.id);
  ctx.redirect(safeNext(next));
});

// ---------- KAN-7 Log out ----------
route('POST', '/logout', (ctx) => {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(ctx.session.id);
  ctx.startSession(null);
  ctx.flash('success', 'You have been logged out.');
  ctx.redirect('/');
});

// ---------- Account home ----------
route('GET', '/account', (ctx) => {
  if (!requireLogin(ctx)) return;
  const u = ctx.user;
  ctx.render('My account', `
<h1>Hello, <span data-testid="account-name">${h(u.name)}</span></h1>
<div class="grid-cards">
  <a class="card tile" href="/account/orders"><strong>My orders</strong><span>Track and cancel orders</span></a>
  <a class="card tile" href="/account/profile"><strong>Profile</strong><span>Name and phone</span></a>
  <a class="card tile" href="/account/addresses"><strong>Delivery addresses</strong><span>Saved addresses</span></a>
  <a class="card tile" href="/account/password"><strong>Change password</strong><span>Keep your account safe</span></a>
  ${ctx.sellerStatus() === 'approved'
    ? '<a class="card tile" href="/seller"><strong>My shop</strong><span>Seller dashboard</span></a>'
    : `<a class="card tile" href="/account/seller"><strong>${ctx.seller() ? 'Seller application' : 'Become a seller'}</strong><span>${ctx.seller() ? 'See your application status' : 'Open your own shop in EShop'}</span></a>`}
</div>`);
});

// ---------- KAN-9 Profile ----------
function profilePage(ctx, { errors = [], values } = {}) {
  const v = values || ctx.user;
  ctx.render('Profile', `
<h1>Profile</h1>
${errorsBox(errors)}
<form method="post" action="/account/profile" class="card form" novalidate>
  ${csrfField(ctx)}
  <label>Email <input type="email" value="${h(ctx.user.email)}" readonly disabled aria-readonly="true"></label>
  <p class="hint">Your email can't be changed here.</p>
  <label>Full name <input name="name" value="${h(v.name)}" required maxlength="100"></label>
  <label>Phone <input type="tel" name="phone" value="${h(v.phone)}" placeholder="+970591234567"></label>
  <p class="hint">Digits only, 7–15 numbers, optional + at the start. Delivery staff use it for cash-on-delivery orders.</p>
  <button type="submit" class="btn">Save</button>
</form>`, { status: errors.length ? 400 : 200 });
}

route('GET', '/account/profile', (ctx) => { if (requireLogin(ctx)) profilePage(ctx); });
route('POST', '/account/profile', (ctx) => {
  if (!requireLogin(ctx)) return;
  const name = str(ctx.body.name);
  const phone = normalizePhone(ctx.body.phone);
  const errors = [];
  if (!name) errors.push('Please enter your name.');
  if (name.length > 100) errors.push('Name is too long.');
  if (phone && !isPhone(phone)) errors.push('Phone number format is not valid. Use 7–15 digits, optionally starting with +.');
  if (errors.length) return profilePage(ctx, { errors, values: { name, phone: ctx.body.phone } });
  db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(name, phone, ctx.user.id);
  ctx.flash('success', 'Profile updated');
  ctx.redirect('/account/profile');
});

// ---------- KAN-11 Change password ----------
function passwordPage(ctx, errors = []) {
  ctx.render('Change password', `
<h1>Change password</h1>
${errorsBox(errors)}
<form method="post" action="/account/password" class="card form" novalidate>
  ${csrfField(ctx)}
  <label>Current password <input type="password" name="current" required autocomplete="current-password"></label>
  <label>New password <input type="password" name="password" required minlength="${MIN_PASSWORD}" autocomplete="new-password" aria-describedby="pw-rules"></label>
  ${passwordRules}
  <button type="submit" class="btn">Change password</button>
  <p class="hint">You'll be logged out on all your other devices.</p>
</form>`, { status: errors.length ? 400 : 200 });
}

route('GET', '/account/password', (ctx) => { if (requireLogin(ctx)) passwordPage(ctx); });
route('POST', '/account/password', (ctx) => {
  if (!requireLogin(ctx)) return;
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(ctx.user.id);
  if (!verifyPassword(ctx.body.current || '', row.password_hash)) return passwordPage(ctx, ['Your current password is incorrect.']);
  const problem = passwordProblem(ctx.body.password || '');
  if (problem) return passwordPage(ctx, [problem]);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(ctx.body.password), ctx.user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(ctx.user.id, ctx.session.id);
  ctx.flash('success', 'Your password was changed. You have been logged out on your other devices.');
  ctx.redirect('/account');
});

// ---------- KAN-8 Forgot / reset password ----------
const RESET_CONFIRMATION = 'If an account exists for that email, we have sent a link to reset the password. The link works for 1 hour.';

route('GET', '/forgot-password', (ctx) => ctx.render('Forgot password', `
<h1>Reset your password</h1>
<form method="post" action="/forgot-password" class="card form" novalidate>
  ${csrfField(ctx)}
  <label>Email <input type="email" name="email" required autocomplete="email"></label>
  <button type="submit" class="btn">Send reset link</button>
</form>`));

route('POST', '/forgot-password', (ctx) => {
  const email = str(ctx.body.email).toLowerCase();
  const user = isEmail(email) ? db.prepare('SELECT id, name, email FROM users WHERE email = ?').get(email) : null;
  if (user) {
    const token = randomToken();
    const expires = new Date(Date.now() + RESET_LINK_MINUTES * 60000).toISOString();
    db.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), user.id, expires);
    sendMail({
      to: user.email,
      subject: 'Reset your EShop password',
      text: `Hello ${user.name},\n\nUse this link to choose a new password. It expires in 1 hour and works once:\n${BASE_URL}/reset-password/${token}\n\nIf you didn't ask for this, you can ignore this email.`,
    });
  }
  // Same answer whether or not the email exists, so the site doesn't reveal accounts.
  ctx.render('Check your email', `<h1>Check your email</h1><div class="alert alert-info" role="status">${h(RESET_CONFIRMATION)}</div><p><a href="/login">Back to log in</a></p>`);
});

function findReset(token) {
  const r = db.prepare('SELECT * FROM password_resets WHERE token_hash = ?').get(sha256(token));
  if (!r || r.used_at || r.expires_at <= new Date().toISOString()) return null;
  return r;
}
const expiredPage = (ctx) => ctx.render('Link expired', '<h1>Link expired</h1><p>This reset link has expired or was already used.</p><p><a class="btn" href="/forgot-password">Request a new link</a></p>', { status: 410 });

function resetPage(ctx, token, errors = []) {
  ctx.render('Choose a new password', `
<h1>Choose a new password</h1>
${errorsBox(errors)}
<form method="post" action="/reset-password/${h(token)}" class="card form" novalidate>
  ${csrfField(ctx)}
  <label>New password <input type="password" name="password" required minlength="${MIN_PASSWORD}" autocomplete="new-password" aria-describedby="pw-rules"></label>
  ${passwordRules}
  <button type="submit" class="btn">Save new password</button>
</form>`, { status: errors.length ? 400 : 200 });
}

route('GET', '/reset-password/:token', (ctx) => (findReset(ctx.params.token) ? resetPage(ctx, ctx.params.token) : expiredPage(ctx)));
route('POST', '/reset-password/:token', (ctx) => {
  const r = findReset(ctx.params.token);
  if (!r) return expiredPage(ctx);
  const problem = passwordProblem(ctx.body.password || '');
  if (problem) return resetPage(ctx, ctx.params.token, [problem]);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(ctx.body.password), r.user_id);
  db.prepare("UPDATE password_resets SET used_at = datetime('now') WHERE id = ?").run(r.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(r.user_id);
  ctx.flash('success', 'Your password was reset. Please log in.');
  ctx.redirect('/login');
});

// ---------- KAN-10 Delivery addresses ----------
const addressLine = (a) => [a.building, a.street, a.area, a.city].map(h).join(', ');

function addressFields(a = {}) {
  return `
  <label>City <input name="city" value="${h(a.city)}" required maxlength="100"></label>
  <label>Area <input name="area" value="${h(a.area)}" required maxlength="100"></label>
  <label>Street <input name="street" value="${h(a.street)}" required maxlength="100"></label>
  <label>Building <input name="building" value="${h(a.building)}" required maxlength="100"></label>
  <label>Notes (optional) <textarea name="notes" maxlength="300">${h(a.notes)}</textarea></label>`;
}

function addressesPage(ctx, { errors = [], values = {} } = {}) {
  const list = db.prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id').all(ctx.user.id);
  const items = list.map((a) => `
  <li class="card address" data-testid="address-${a.id}">
    <div>${addressLine(a)}${a.notes ? `<br><small>${h(a.notes)}</small>` : ''} ${a.is_default ? '<span class="badge badge-in">Default</span>' : ''}</div>
    <div class="actions">
      <a href="/account/addresses/${a.id}/edit">Edit</a>
      ${a.is_default ? '' : `<form method="post" action="/account/addresses/${a.id}/default" class="inline">${csrfField(ctx)}<button class="link-button">Make default</button></form>`}
      <form method="post" action="/account/addresses/${a.id}/delete" class="inline">${csrfField(ctx)}<button class="link-button danger">Delete</button></form>
    </div>
  </li>`).join('');
  ctx.render('Delivery addresses', `
<h1>Delivery addresses</h1>
${list.length ? `<ul class="plain">${items}</ul>` : '<p>You have no saved addresses yet.</p>'}
<h2>Add an address</h2>
${errorsBox(errors)}
<form method="post" action="/account/addresses" class="card form" novalidate>
  ${csrfField(ctx)}
  ${addressFields(values)}
  <label class="check"><input type="checkbox" name="is_default" value="1"> Make this my default address</label>
  <button type="submit" class="btn">Save address</button>
</form>`, { status: errors.length ? 400 : 200 });
}

function saveAddress(userId, a, makeDefault, id = null) {
  const hasDefault = db.prepare('SELECT 1 FROM addresses WHERE user_id = ? AND is_default = 1').get(userId);
  const asDefault = makeDefault || !hasDefault ? 1 : 0;
  if (asDefault) db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(userId);
  if (id) {
    db.prepare('UPDATE addresses SET city=?, area=?, street=?, building=?, notes=?, is_default = MAX(is_default, ?) WHERE id = ? AND user_id = ?')
      .run(a.city, a.area, a.street, a.building, a.notes, asDefault, id, userId);
    return id;
  }
  return Number(db.prepare('INSERT INTO addresses (user_id, city, area, street, building, notes, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(userId, a.city, a.area, a.street, a.building, a.notes, asDefault).lastInsertRowid);
}

route('GET', '/account/addresses', (ctx) => { if (requireLogin(ctx)) addressesPage(ctx); });
route('POST', '/account/addresses', (ctx) => {
  if (!requireLogin(ctx)) return;
  const { address, errors } = validateAddress(ctx.body);
  if (errors.length) return addressesPage(ctx, { errors, values: address });
  saveAddress(ctx.user.id, address, ctx.body.is_default === '1');
  ctx.flash('success', 'Address saved.');
  ctx.redirect('/account/addresses');
});

const ownAddress = (ctx) => db.prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?').get(Number(ctx.params.id), ctx.user.id);

function editAddressPage(ctx, a, errors = []) {
  ctx.render('Edit address', `
<h1>Edit address</h1>
${errorsBox(errors)}
<form method="post" action="/account/addresses/${a.id}/edit" class="card form" novalidate>
  ${csrfField(ctx)}
  ${addressFields(a)}
  <button type="submit" class="btn">Save changes</button> <a href="/account/addresses">Cancel</a>
</form>`, { status: errors.length ? 400 : 200 });
}

route('GET', '/account/addresses/:id/edit', (ctx) => {
  if (!requireLogin(ctx)) return;
  const a = ownAddress(ctx);
  return a ? editAddressPage(ctx, a) : notFound(ctx, 'Address not found');
});
route('POST', '/account/addresses/:id/edit', (ctx) => {
  if (!requireLogin(ctx)) return;
  const a = ownAddress(ctx);
  if (!a) return notFound(ctx, 'Address not found');
  const { address, errors } = validateAddress(ctx.body);
  if (errors.length) return editAddressPage(ctx, { ...address, id: a.id }, errors);
  saveAddress(ctx.user.id, address, false, a.id);
  ctx.flash('success', 'Address updated.');
  ctx.redirect('/account/addresses');
});
route('POST', '/account/addresses/:id/default', (ctx) => {
  if (!requireLogin(ctx)) return;
  const a = ownAddress(ctx);
  if (!a) return notFound(ctx, 'Address not found');
  db.prepare('UPDATE addresses SET is_default = CASE WHEN id = ? THEN 1 ELSE 0 END WHERE user_id = ?').run(a.id, ctx.user.id);
  ctx.flash('success', 'Default address changed.');
  ctx.redirect('/account/addresses');
});
route('POST', '/account/addresses/:id/delete', (ctx) => {
  if (!requireLogin(ctx)) return;
  const a = ownAddress(ctx);
  if (!a) return notFound(ctx, 'Address not found');
  if (a.is_default) {
    ctx.flash('error', "You can't delete your default address. Choose another default address first.");
    return ctx.redirect('/account/addresses');
  }
  db.prepare('DELETE FROM addresses WHERE id = ?').run(a.id);
  ctx.flash('success', 'Address deleted.');
  ctx.redirect('/account/addresses');
});

module.exports = { addressFields, addressLine, saveAddress, logIn, passwordRules };
