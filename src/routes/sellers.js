// Epic KAN-35 Marketplace Sellers: KAN-36 apply, KAN-37 admin review,
// KAN-38 seller products, KAN-39 seller orders, KAN-40 sales summary, KAN-41 shop page.
const { db, getSettings, VISIBLE } = require('../db');
const { route, requireLogin, notFound } = require('../app');
const { h, money, csrfField, errorsBox, productImage, pager } = require('../views');
const { str, normalizePhone, isPhone, parseWholeNumber } = require('../validate');
const { productFormHtml, readProduct, saveUploads } = require('../productForm');
const { statusBadge } = require('./checkout');
const { addressLine, logIn, passwordRules } = require('./accounts');
const { transaction } = require('../db');
const { hashPassword } = require('../security');
const { isEmail, passwordProblem } = require('../validate');
const { MIN_PASSWORD } = require('../config');
const { productCard } = require('./catalog');
const { PAGE_SIZE } = require('../config');

const STATUS_TEXT = {
  pending: 'Your application is waiting for approval.',
  approved: 'Your shop is open.',
  rejected: 'Your application was not approved.',
  suspended: 'Your shop is suspended. Its products are hidden from the store. Please contact the store admin.',
};
const sellerBadge = (s) => `<span class="badge seller-${h(s)}" data-testid="seller-status">${h(s[0].toUpperCase() + s.slice(1))}</span>`;

// ---------- KAN-36 Apply to become a seller ----------
function applyPage(ctx, { errors = [], values = {} } = {}) {
  const existing = ctx.seller();
  if (existing) {
    return ctx.render('Seller account', `
<h1>Seller account</h1>
<div class="card">
  <p><strong>${h(existing.shop_name)}</strong> ${sellerBadge(existing.status)}</p>
  <p>${h(STATUS_TEXT[existing.status])}</p>
  ${existing.status === 'approved' ? '<p><a class="btn" href="/seller">Open my seller dashboard</a></p>' : ''}
</div>`);
  }
  ctx.render('Become a seller', `
<h1>Become a seller</h1>
<p>Open your own shop in EShop. The store team reviews every application.</p>
${errorsBox(errors)}
<form method="post" action="/account/seller" class="card form" novalidate>
  ${csrfField(ctx)}
  <label>Shop name <input name="shop_name" value="${h(values.shop_name)}" required maxlength="60"></label>
  <label>About your shop <textarea name="description" rows="4" maxlength="1000">${h(values.description)}</textarea></label>
  <label>Phone <input type="tel" name="phone" value="${h(values.phone ?? ctx.user.phone)}" required placeholder="+970591234567"></label>
  <button type="submit" class="btn">Send application</button>
</form>`, { status: errors.length ? 400 : 200 });
}

route('GET', '/account/seller', (ctx) => { if (requireLogin(ctx)) applyPage(ctx); });
route('POST', '/account/seller', (ctx) => {
  if (!requireLogin(ctx)) return;
  if (ctx.seller()) return ctx.redirect('/account/seller');
  const shopName = str(ctx.body.shop_name).replace(/\s+/g, ' ');
  const description = str(ctx.body.description);
  const phone = normalizePhone(ctx.body.phone);
  const errors = shopProblems(shopName, description, phone);
  if (errors.length) return applyPage(ctx, { errors, values: { shop_name: shopName, description, phone: ctx.body.phone } });
  db.prepare("INSERT INTO sellers (user_id, shop_name, description, phone, status) VALUES (?, ?, ?, ?, 'pending')")
    .run(ctx.user.id, shopName, description, phone);
  ctx.flash('success', 'Your application is waiting for approval.');
  ctx.redirect('/account/seller');
});

// ---------- KAN-42 Seller sign-up in one step ----------
function shopProblems(shopName, description, phone) {
  const errors = [];
  if (!shopName) errors.push('Please enter a shop name.');
  else if (shopName.length > 60) errors.push('Shop name is too long (max 60 characters).');
  else if (/^eshop$/i.test(shopName) || db.prepare('SELECT 1 FROM sellers WHERE shop_name = ?').get(shopName)) errors.push('This shop name is taken.');
  if (description.length > 1000) errors.push('The description is too long (max 1000 characters).');
  if (!isPhone(phone)) errors.push('Phone number format is not valid. Use 7–15 digits, optionally starting with +.');
  return errors;
}

function sellPage(ctx, { errors = [], values = {} } = {}) {
  ctx.render('Sell on EShop', `
<section class="hero shop-hero"><h1>Sell on EShop</h1><p>Open your shop in a few minutes. Payment is cash on delivery, and we deliver for you.</p></section>
${errorsBox(errors)}
<form method="post" action="/sell" class="card form" novalidate>
  ${csrfField(ctx)}
  <h2>Your account</h2>
  <label>Full name <input name="name" value="${h(values.name)}" required maxlength="100" autocomplete="name"></label>
  <label>Email <input type="email" name="email" value="${h(values.email)}" required autocomplete="email"></label>
  <label>Password <input type="password" name="password" required minlength="${MIN_PASSWORD}" autocomplete="new-password" aria-describedby="pw-rules"></label>
  ${passwordRules}
  <h2>Your shop</h2>
  <label>Shop name <input name="shop_name" value="${h(values.shop_name)}" required maxlength="60"></label>
  <label>About your shop (optional) <textarea name="description" rows="4" maxlength="1000">${h(values.description)}</textarea></label>
  <label>Phone <input type="tel" name="phone" value="${h(values.phone)}" required placeholder="+970591234567"></label>
  <button type="submit" class="btn">Create my seller account</button>
  <p>Already have an account? <a href="/login?next=/account/seller">Log in</a> and apply from your account.</p>
</form>`, { status: errors.length ? 400 : 200 });
}

route('GET', '/sell', (ctx) => (ctx.user ? ctx.redirect('/account/seller') : sellPage(ctx)));
route('POST', '/sell', (ctx) => {
  if (ctx.user) return ctx.redirect('/account/seller');
  const name = str(ctx.body.name);
  const email = str(ctx.body.email).toLowerCase();
  const password = ctx.body.password || '';
  const shopName = str(ctx.body.shop_name).replace(/\s+/g, ' ');
  const description = str(ctx.body.description);
  const phone = normalizePhone(ctx.body.phone);
  const errors = [];
  if (!name) errors.push('Please enter your name.');
  if (name.length > 100) errors.push('Name is too long.');
  if (!isEmail(email)) errors.push('Please enter a valid email address.');
  const pw = passwordProblem(password);
  if (pw) errors.push(pw);
  if (isEmail(email) && db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) errors.push('This email is already registered.');
  errors.push(...shopProblems(shopName, description, phone));
  if (errors.length) return sellPage(ctx, { errors, values: { name, email, shop_name: shopName, description, phone: ctx.body.phone } });
  // Account and application are created together: both or neither.
  const userId = transaction(() => {
    const uid = Number(db.prepare("INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, 'customer')")
      .run(name, email, phone, hashPassword(password)).lastInsertRowid);
    db.prepare("INSERT INTO sellers (user_id, shop_name, description, phone, status) VALUES (?, ?, ?, ?, 'pending')").run(uid, shopName, description, phone);
    return uid;
  });
  logIn(ctx, userId);
  ctx.flash('success', 'Your application is waiting for approval.');
  ctx.redirect('/account/seller');
});

// Only approved sellers may use /seller pages.
function requireSeller(ctx) {
  if (!requireLogin(ctx)) return null;
  const s = ctx.seller();
  if (!s) { ctx.redirect('/account/seller'); return null; }
  if (s.status !== 'approved') {
    ctx.render('Seller dashboard', `<h1>Access denied</h1><p>${h(STATUS_TEXT[s.status])}</p><p><a href="/account/seller">See my application</a></p>`, { status: 403 });
    return null;
  }
  return s;
}
const sellerPage = (ctx, title, body, status = 200) => ctx.render(title, body, { seller: true, status });

// ---------- KAN-40 Dashboard and sales summary ----------
route('GET', '/seller', (ctx) => {
  const s = requireSeller(ctx);
  if (!s) return;
  const one = (sql, ...a) => db.prepare(sql).get(...a).n;
  const products = one('SELECT COUNT(*) n FROM products WHERE seller_id = ?', s.id);
  const outOfStock = one('SELECT COUNT(*) n FROM products WHERE seller_id = ? AND stock = 0', s.id);
  const openOrders = one(`SELECT COUNT(DISTINCT o.id) n FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE oi.seller_id = ? AND o.status IN ('New','Confirmed','Shipped')`, s.id);
  const toPrepare = one(`SELECT COUNT(*) n FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE oi.seller_id = ? AND o.status IN ('New','Confirmed') AND oi.seller_ready_at IS NULL`, s.id);
  const sales = one(`SELECT COALESCE(SUM(oi.price_cents * oi.qty), 0) n FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE oi.seller_id = ? AND o.status = 'Delivered'`, s.id);
  sellerPage(ctx, 'Seller dashboard', `
<h1>${h(s.shop_name)} <small class="muted">seller dashboard</small></h1>
<div class="grid-cards" data-testid="seller-summary">
  <a class="card tile" href="/seller/products"><strong data-testid="sum-products">${products}</strong><span>Products</span></a>
  <a class="card tile" href="/seller/products"><strong data-testid="sum-out">${outOfStock}</strong><span>Out of stock</span></a>
  <a class="card tile" href="/seller/orders"><strong data-testid="sum-open">${openOrders}</strong><span>Open orders</span></a>
  <a class="card tile" href="/seller/orders"><strong data-testid="sum-prepare">${toPrepare}</strong><span>Items to prepare</span></a>
  <div class="card tile"><strong data-testid="sum-sales">${money(sales)}</strong><span>Delivered sales</span></div>
</div>
<p class="hint">Delivered sales count your items in delivered orders only. Cancelled orders are never counted.</p>`);
});

// ---------- KAN-38 Seller products ----------
route('GET', '/seller/products', (ctx) => {
  const s = requireSeller(ctx);
  if (!s) return;
  const rows = db.prepare('SELECT p.*, c.name AS category FROM products p JOIN categories c ON c.id = p.category_id WHERE p.seller_id = ? ORDER BY p.id DESC').all(s.id);
  sellerPage(ctx, 'My products', `
<h1>My products <a class="btn btn-small" href="/seller/products/new">Add product</a></h1>
${rows.length ? `<table class="table"><thead><tr><th></th><th>Name</th><th>Category</th><th>Price</th><th>Stock</th><th>Visible</th><th></th></tr></thead><tbody>
${rows.map((p) => `<tr class="${p.hidden ? 'muted-row' : ''}" data-testid="seller-product-row">
  <td><img src="${h(productImage(p))}" alt="" width="48" height="33"></td>
  <td>${h(p.name)}</td><td>${h(p.category)}</td><td>${money(p.price_cents)}</td>
  <td><form method="post" action="/seller/products/${p.id}/stock" class="inline">${csrfField(ctx)}
    <input name="stock" value="${p.stock}" inputmode="numeric" size="4" aria-label="Stock for ${h(p.name)}"><button class="btn btn-small">Save</button></form></td>
  <td>${p.hidden ? 'Hidden' : 'Visible'}</td>
  <td class="actions"><a href="/seller/products/${p.id}/edit">Edit</a>
    <form method="post" action="/seller/products/${p.id}/visibility" class="inline">${csrfField(ctx)}
      <input type="hidden" name="hidden" value="${p.hidden ? '0' : '1'}"><button class="link-button">${p.hidden ? 'Show' : 'Hide'}</button></form></td>
</tr>`).join('')}</tbody></table>` : '<div class="empty"><p>You have no products yet.</p><p><a class="btn" href="/seller/products/new">Add your first product</a></p></div>'}`);
});

const ownProduct = (ctx, s) => db.prepare('SELECT * FROM products WHERE id = ? AND seller_id = ?').get(Number(ctx.params.id), s.id);

function sellerProductForm(ctx, { p = {}, errors = [], action }) {
  sellerPage(ctx, p.id ? 'Edit product' : 'Add product',
    productFormHtml(ctx, { p, errors, action, cancelHref: '/seller/products', title: p.id ? 'Edit product' : 'Add product' }),
    errors.length ? 400 : 200);
}

route('GET', '/seller/products/new', (ctx) => { if (requireSeller(ctx)) sellerProductForm(ctx, { action: '/seller/products/new' }); });
route('POST', '/seller/products/new', (ctx) => {
  const s = requireSeller(ctx);
  if (!s) return;
  const result = readProduct(ctx);
  const { p, errors, values } = result;
  if (errors.length) return sellerProductForm(ctx, { p, errors, action: '/seller/products/new' });
  db.prepare('INSERT INTO products (category_id, name, description, price_cents, stock, images, hidden, seller_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(values.category_id, p.name, p.description, values.price_cents, values.stock_n, saveUploads(result), p.hidden, s.id);
  ctx.flash('success', `Product "${p.name}" added.`);
  ctx.redirect('/seller/products');
});
route('GET', '/seller/products/:id/edit', (ctx) => {
  const s = requireSeller(ctx);
  if (!s) return;
  const p = ownProduct(ctx, s);
  return p ? sellerProductForm(ctx, { p, action: `/seller/products/${p.id}/edit` }) : notFound(ctx, 'Product not found');
});
route('POST', '/seller/products/:id/edit', (ctx) => {
  const s = requireSeller(ctx);
  if (!s) return;
  const existing = ownProduct(ctx, s);
  if (!existing) return notFound(ctx, 'Product not found');
  const result = readProduct(ctx);
  const { p, errors, values } = result;
  if (errors.length) return sellerProductForm(ctx, { p: { ...p, id: existing.id }, errors, action: `/seller/products/${existing.id}/edit` });
  db.prepare('UPDATE products SET category_id=?, name=?, description=?, price_cents=?, stock=?, images=?, hidden=? WHERE id = ? AND seller_id = ?')
    .run(values.category_id, p.name, p.description, values.price_cents, values.stock_n, saveUploads(result), p.hidden, existing.id, s.id);
  ctx.flash('success', `Product "${p.name}" saved.`);
  ctx.redirect('/seller/products');
});
route('POST', '/seller/products/:id/visibility', (ctx) => {
  const s = requireSeller(ctx);
  if (!s) return;
  const p = ownProduct(ctx, s);
  if (!p) return notFound(ctx, 'Product not found');
  const hidden = ctx.body.hidden === '1' ? 1 : 0;
  db.prepare('UPDATE products SET hidden = ? WHERE id = ? AND seller_id = ?').run(hidden, p.id, s.id);
  ctx.flash('success', `"${p.name}" is now ${hidden ? 'hidden from' : 'visible in'} the store.`);
  ctx.redirect('/seller/products');
});
route('POST', '/seller/products/:id/stock', (ctx) => {
  const s = requireSeller(ctx);
  if (!s) return;
  const p = ownProduct(ctx, s);
  if (!p) return notFound(ctx, 'Product not found');
  const stock = parseWholeNumber(ctx.body.stock);
  if (stock === null) {
    ctx.flash('error', `Stock for "${p.name}" must be a whole number of 0 or more. Nothing was changed.`);
  } else {
    db.prepare('UPDATE products SET stock = ? WHERE id = ? AND seller_id = ?').run(stock, p.id, s.id);
    ctx.flash('success', `Stock for "${p.name}" set to ${stock}.`);
  }
  ctx.redirect('/seller/products');
});

// ---------- KAN-39 Seller orders ----------
route('GET', '/seller/orders', (ctx) => {
  const s = requireSeller(ctx);
  if (!s) return;
  const rows = db.prepare(`SELECT o.id, o.number, o.created_at, o.status, SUM(oi.price_cents * oi.qty) AS my_total,
      SUM(CASE WHEN oi.seller_ready_at IS NULL THEN 1 ELSE 0 END) AS not_ready
    FROM orders o JOIN order_items oi ON oi.order_id = o.id WHERE oi.seller_id = ? GROUP BY o.id ORDER BY o.id DESC`).all(s.id);
  sellerPage(ctx, 'Orders', `
<h1>Orders with my products</h1>
${rows.length ? `<table class="table"><thead><tr><th>Order</th><th>Date (UTC)</th><th>My items total</th><th>Order status</th><th>My items</th></tr></thead><tbody>
${rows.map((o) => `<tr data-testid="seller-order-row"><td><a href="/seller/orders/${h(o.number)}">${h(o.number)}</a></td><td>${h(o.created_at.slice(0, 16))}</td>
  <td>${money(o.my_total)}</td><td>${statusBadge(o.status)}</td>
  <td>${o.not_ready ? '<span class="badge badge-low">Preparing</span>' : '<span class="badge badge-in">Ready</span>'}</td></tr>`).join('')}
</tbody></table>` : '<div class="empty"><p>No orders with your products yet.</p></div>'}`);
});

const READY_ALLOWED = ['New', 'Confirmed'];
function sellerOrder(ctx, s) {
  const o = db.prepare('SELECT * FROM orders WHERE number = ?').get(ctx.params.number);
  if (!o) return null;
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ? AND seller_id = ? ORDER BY id').all(o.id, s.id);
  return items.length ? { o, items } : null;
}

route('GET', '/seller/orders/:number', (ctx) => {
  const s = requireSeller(ctx);
  if (!s) return;
  const found = sellerOrder(ctx, s);
  if (!found) return notFound(ctx, 'Order not found');
  const { o, items } = found;
  const myTotal = items.reduce((t, i) => t + i.price_cents * i.qty, 0);
  const allReady = items.every((i) => i.seller_ready_at);
  sellerPage(ctx, `Order ${o.number}`, `
<h1>Order ${h(o.number)} ${statusBadge(o.status)}</h1>
<div class="two-col">
  <section class="card">
    <h2>My items in this order</h2>
    <table class="table"><thead><tr><th>Item</th><th>Price</th><th>Qty</th><th>Total</th><th></th></tr></thead><tbody>
    ${items.map((i) => `<tr data-testid="seller-order-item"><td>${h(i.name)}</td><td>${money(i.price_cents)}</td><td>${i.qty}</td><td>${money(i.price_cents * i.qty)}</td>
      <td>${i.seller_ready_at ? '<span class="badge badge-in">Ready</span>' : '<span class="badge badge-low">Preparing</span>'}</td></tr>`).join('')}
    </tbody></table>
    <p>My items total: <strong data-testid="seller-items-total">${money(myTotal)}</strong></p>
    ${allReady ? '' : READY_ALLOWED.includes(o.status)
    ? `<form method="post" action="/seller/orders/${h(o.number)}/ready">${csrfField(ctx)}<button class="btn">Mark my items as ready</button></form>`
    : `<p class="hint">This order is ${h(o.status)}, so items can't be marked ready.</p>`}
  </section>
  <section class="card">
    <h2>Deliver to</h2>
    <p>${h(o.customer_name)}<br>Phone: <strong>${h(o.phone)}</strong></p>
    <p>${addressLine(o)}${o.notes ? `<br><small>${h(o.notes)}</small>` : ''}</p>
    <p class="hint">The EShop team delivers the order and collects the cash.</p>
  </section>
</div>`);
});

route('POST', '/seller/orders/:number/ready', (ctx) => {
  const s = requireSeller(ctx);
  if (!s) return;
  const found = sellerOrder(ctx, s);
  if (!found) return notFound(ctx, 'Order not found');
  const { o } = found;
  if (!READY_ALLOWED.includes(o.status)) {
    ctx.flash('error', `This order is ${o.status}, so items can't be marked ready.`);
  } else {
    db.prepare("UPDATE order_items SET seller_ready_at = datetime('now') WHERE order_id = ? AND seller_id = ? AND seller_ready_at IS NULL").run(o.id, s.id);
    ctx.flash('success', 'Your items are marked as ready.');
  }
  ctx.redirect(`/seller/orders/${o.number}`);
});

// ---------- KAN-41 Public shop page ----------
route('GET', '/shop/:id', (ctx) => {
  const s = db.prepare("SELECT * FROM sellers WHERE id = ? AND status = 'approved'").get(Number(ctx.params.id));
  if (!s) return notFound(ctx, 'Shop not found');
  const settings = getSettings();
  const total = db.prepare(`SELECT COUNT(*) n FROM products p WHERE p.seller_id = ? AND ${VISIBLE}`).get(s.id).n;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pg = Math.min(Math.max(1, parseWholeNumber(ctx.query.get('page') || '1') || 1), pages);
  const rows = db.prepare(`SELECT p.* FROM products p WHERE p.seller_id = ? AND ${VISIBLE} ORDER BY p.created_at DESC, p.id DESC LIMIT ? OFFSET ?`)
    .all(s.id, PAGE_SIZE, (pg - 1) * PAGE_SIZE);
  ctx.render(s.shop_name, `
<section class="hero shop-hero">
  <h1 data-testid="shop-name">${h(s.shop_name)}</h1>
  ${s.description ? `<p>${h(s.description).replace(/\n/g, '<br>')}</p>` : ''}
</section>
<p class="muted">${total} product${total === 1 ? '' : 's'}</p>
${rows.length ? `<ul class="products plain">${rows.map((p) => productCard(ctx, p, settings.lowStockLimit)).join('')}</ul>` : '<div class="empty"><p>This shop has no products yet.</p></div>'}
${pager(ctx, pg, pages)}`);
});

// ---------- KAN-37 Admin: review sellers ----------
const SELLER_MOVES = { pending: ['approved', 'rejected'], approved: ['suspended'], suspended: ['approved'], rejected: ['approved'] };
const MOVE_LABEL = { approved: 'Approve', rejected: 'Reject', suspended: 'Suspend' };

route('GET', '/admin/sellers', (ctx) => {
  const status = ['pending', 'approved', 'rejected', 'suspended'].includes(ctx.query.get('status')) ? ctx.query.get('status') : '';
  const rows = db.prepare(`SELECT s.*, u.name AS owner, u.email, (SELECT COUNT(*) FROM products p WHERE p.seller_id = s.id) AS n
    FROM sellers s JOIN users u ON u.id = s.user_id ${status ? 'WHERE s.status = ?' : ''} ORDER BY s.status = 'pending' DESC, s.id DESC`).all(...(status ? [status] : []));
  ctx.render('Sellers', `
<h1>Sellers</h1>
<form method="get" action="/admin/sellers" class="filters card">
  <label>Status <select name="status"><option value="">All</option>
    ${['pending', 'approved', 'rejected', 'suspended'].map((x) => `<option value="${x}" ${x === status ? 'selected' : ''}>${x[0].toUpperCase() + x.slice(1)}</option>`).join('')}
  </select></label><button class="btn btn-small">Filter</button>
</form>
${rows.length ? `<table class="table"><thead><tr><th>Shop</th><th>Owner</th><th>Phone</th><th>Products</th><th>Status</th><th>Actions</th></tr></thead><tbody>
${rows.map((s) => `<tr data-testid="admin-seller-row">
  <td>${s.status === 'approved' ? `<a href="/shop/${s.id}">${h(s.shop_name)}</a>` : h(s.shop_name)}${s.description ? `<br><small class="muted">${h(s.description.slice(0, 120))}</small>` : ''}</td>
  <td>${h(s.owner)}<br><small>${h(s.email)}</small></td><td>${h(s.phone)}</td><td>${s.n}</td><td>${sellerBadge(s.status)}</td>
  <td class="actions">${(SELLER_MOVES[s.status] || []).map((to) => `<form method="post" action="/admin/sellers/${s.id}/status" class="inline">${csrfField(ctx)}
    <input type="hidden" name="to" value="${to}"><button class="btn btn-small ${to === 'approved' ? '' : 'btn-danger'}">${s.status === 'suspended' && to === 'approved' ? 'Reactivate' : MOVE_LABEL[to]}</button></form>`).join(' ')}</td>
</tr>`).join('')}</tbody></table>` : '<p>No sellers yet.</p>'}`, { admin: true });
});

route('POST', '/admin/sellers/:id/status', (ctx) => {
  const s = db.prepare('SELECT * FROM sellers WHERE id = ?').get(Number(ctx.params.id));
  if (!s) return notFound(ctx, 'Seller not found');
  const to = str(ctx.body.to);
  if (!(SELLER_MOVES[s.status] || []).includes(to)) {
    ctx.flash('error', `A seller can't move from ${s.status} to ${to || 'nothing'}.`);
  } else {
    db.prepare('UPDATE sellers SET status = ? WHERE id = ?').run(to, s.id);
    ctx.flash('success', `"${s.shop_name}" is now ${to}.`);
  }
  ctx.redirect('/admin/sellers');
});

module.exports = {};
