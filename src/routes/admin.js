// Epic KAN-15 Admin Panel: KAN-29 admin role (checked in app.js for every /admin page),
// KAN-30 products, KAN-31 categories, KAN-32 stock, KAN-33 orders, KAN-34 customers.
const { db, getSettings, setSetting } = require('../db');
const { route, notFound } = require('../app');
const { h, money, centsToInput, csrfField, errorsBox, productImage, pager } = require('../views');
const { productFormHtml, readProduct, saveUploads } = require('../productForm');
const { str, parseMoney, parseWholeNumber } = require('../validate');
const { STATUSES, TRANSITIONS, changeStatus, orderItems, orderHistory } = require('../orders');
const { statusBadge } = require('./checkout');
const { addressLine } = require('./accounts');
const { PAGE_SIZE } = require('../config');

const page = (ctx, title, body, status = 200) => ctx.render(title, body, { admin: true, status });

// ---------- Dashboard ----------
route('GET', '/admin', (ctx) => {
  const s = getSettings();
  const count = (sql, ...a) => db.prepare(sql).get(...a).n;
  const failed = db.prepare("SELECT * FROM email_log WHERE status = 'failed' ORDER BY id DESC LIMIT 10").all();
  page(ctx, 'Admin', `
<h1>Admin dashboard</h1>
<div class="grid-cards">
  <a class="card tile" href="/admin/orders?status=New"><strong>${count("SELECT COUNT(*) n FROM orders WHERE status = 'New'")}</strong><span>New orders</span></a>
  <a class="card tile" href="/admin/orders?status=Confirmed"><strong>${count("SELECT COUNT(*) n FROM orders WHERE status = 'Confirmed'")}</strong><span>Confirmed, to ship</span></a>
  <a class="card tile" href="/admin/stock"><strong>${count('SELECT COUNT(*) n FROM products WHERE hidden = 0 AND stock < ?', s.lowStockLimit)}</strong><span>Low-stock products</span></a>
  <a class="card tile" href="/admin/customers"><strong>${count("SELECT COUNT(*) n FROM users WHERE role = 'customer'")}</strong><span>Customers</span></a>
  <a class="card tile" href="/admin/sellers?status=pending"><strong>${count("SELECT COUNT(*) n FROM sellers WHERE status = 'pending'")}</strong><span>Seller applications</span></a>
</div>
<h2>Failed emails</h2>
${failed.length ? `<table class="table"><thead><tr><th>When (UTC)</th><th>To</th><th>Subject</th><th>Error</th></tr></thead><tbody>
${failed.map((e) => `<tr><td>${h(e.created_at)}</td><td>${h(e.recipient)}</td><td>${h(e.subject)}</td><td>${h(e.error)}</td></tr>`).join('')}</tbody></table>` : '<p>No failed emails.</p>'}`);
});

// ---------- KAN-30 Products ----------
route('GET', '/admin/products', (ctx) => {
  const products = db.prepare(`SELECT p.*, c.name AS category, s.shop_name, s.status AS seller_status FROM products p JOIN categories c ON c.id = p.category_id
    LEFT JOIN sellers s ON s.id = p.seller_id ORDER BY p.id DESC`).all();
  page(ctx, 'Products', `
<h1>Products <a class="btn btn-small" href="/admin/products/new">Add product</a></h1>
<table class="table"><thead><tr><th></th><th>Name</th><th>Seller</th><th>Category</th><th>Price</th><th>Stock</th><th>Visible</th><th></th></tr></thead><tbody>
${products.map((p) => `<tr class="${p.hidden ? 'muted-row' : ''}" data-testid="admin-product-row">
  <td><img src="${h(productImage(p))}" alt="" width="48" height="33"></td>
  <td>${h(p.name)}</td><td>${p.seller_id ? `${h(p.shop_name)}${p.seller_status !== 'approved' ? ` <small>(${h(p.seller_status)})</small>` : ''}` : 'EShop'}</td><td>${h(p.category)}</td><td>${money(p.price_cents)}</td><td>${p.stock}</td>
  <td>${p.hidden ? 'Hidden' : 'Visible'}</td>
  <td class="actions"><a href="/admin/products/${p.id}/edit">Edit</a>
    <form method="post" action="/admin/products/${p.id}/visibility" class="inline">${csrfField(ctx)}
      <input type="hidden" name="hidden" value="${p.hidden ? '0' : '1'}"><button class="link-button">${p.hidden ? 'Show' : 'Hide'}</button></form></td>
</tr>`).join('')}
</tbody></table>`);
});

function productForm(ctx, { p = {}, errors = [], action }) {
  page(ctx, p.id ? 'Edit product' : 'Add product',
    productFormHtml(ctx, { p, errors, action, cancelHref: '/admin/products', title: p.id ? 'Edit product' : 'Add product' }),
    errors.length ? 400 : 200);
}

route('GET', '/admin/products/new', (ctx) => productForm(ctx, { action: '/admin/products/new' }));
route('POST', '/admin/products/new', (ctx) => {
  const result = readProduct(ctx);
  const { p, errors, values } = result;
  if (errors.length) return productForm(ctx, { p, errors, action: '/admin/products/new' });
  db.prepare('INSERT INTO products (category_id, name, description, price_cents, stock, images, hidden) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(values.category_id, p.name, p.description, values.price_cents, values.stock_n, saveUploads(result), p.hidden);
  ctx.flash('success', `Product "${p.name}" added.`);
  ctx.redirect('/admin/products');
});

const getProduct = (ctx) => db.prepare('SELECT * FROM products WHERE id = ?').get(Number(ctx.params.id));

route('GET', '/admin/products/:id/edit', (ctx) => {
  const p = getProduct(ctx);
  return p ? productForm(ctx, { p, action: `/admin/products/${p.id}/edit` }) : notFound(ctx, 'Product not found');
});
route('POST', '/admin/products/:id/edit', (ctx) => {
  const existing = getProduct(ctx);
  if (!existing) return notFound(ctx, 'Product not found');
  const result = readProduct(ctx);
  const { p, errors, values } = result;
  if (errors.length) return productForm(ctx, { p: { ...p, id: existing.id }, errors, action: `/admin/products/${existing.id}/edit` });
  db.prepare('UPDATE products SET category_id=?, name=?, description=?, price_cents=?, stock=?, images=?, hidden=? WHERE id = ?')
    .run(values.category_id, p.name, p.description, values.price_cents, values.stock_n, saveUploads(result), p.hidden, existing.id);
  ctx.flash('success', `Product "${p.name}" saved.`);
  ctx.redirect('/admin/products');
});
route('POST', '/admin/products/:id/visibility', (ctx) => {
  const p = getProduct(ctx);
  if (!p) return notFound(ctx, 'Product not found');
  const hidden = ctx.body.hidden === '1' ? 1 : 0;
  db.prepare('UPDATE products SET hidden = ? WHERE id = ?').run(hidden, p.id);
  ctx.flash('success', `"${p.name}" is now ${hidden ? 'hidden from' : 'visible in'} the store.`);
  ctx.redirect('/admin/products');
});

// ---------- KAN-31 Categories ----------
function categoriesPage(ctx, errors = []) {
  const cats = db.prepare('SELECT c.*, COUNT(p.id) AS n FROM categories c LEFT JOIN products p ON p.category_id = c.id GROUP BY c.id ORDER BY c.name').all();
  page(ctx, 'Categories', `
<h1>Categories</h1>
${errorsBox(errors)}
<form method="post" action="/admin/categories" class="card form inline-form" novalidate>
  ${csrfField(ctx)}<label>New category <input name="name" required maxlength="80"></label><button class="btn btn-small">Add</button>
</form>
<table class="table"><thead><tr><th>Name</th><th>Products</th><th>Rename</th><th></th></tr></thead><tbody>
${cats.map((c) => `<tr data-testid="category-row">
  <td>${h(c.name)}</td><td>${c.n}</td>
  <td><form method="post" action="/admin/categories/${c.id}/rename" class="inline">${csrfField(ctx)}
    <input name="name" value="${h(c.name)}" aria-label="New name for ${h(c.name)}" maxlength="80"><button class="btn btn-small">Rename</button></form></td>
  <td><form method="post" action="/admin/categories/${c.id}/delete" class="inline">${csrfField(ctx)}<button class="link-button danger">Remove</button></form></td>
</tr>`).join('')}
</tbody></table>`, errors.length ? 400 : 200);
}

function categoryNameErrors(name, exceptId = 0) {
  if (!name) return ['Category name is required.'];
  if (name.length > 80) return ['Category name is too long.'];
  if (db.prepare('SELECT 1 FROM categories WHERE name = ? AND id != ?').get(name, exceptId)) return ['Category already exists.'];
  return [];
}

route('GET', '/admin/categories', (ctx) => categoriesPage(ctx));
route('POST', '/admin/categories', (ctx) => {
  const name = str(ctx.body.name);
  const errors = categoryNameErrors(name);
  if (errors.length) return categoriesPage(ctx, errors);
  db.prepare('INSERT INTO categories (name) VALUES (?)').run(name);
  ctx.flash('success', `Category "${name}" created.`);
  ctx.redirect('/admin/categories');
});
route('POST', '/admin/categories/:id/rename', (ctx) => {
  const id = Number(ctx.params.id);
  if (!db.prepare('SELECT 1 FROM categories WHERE id = ?').get(id)) return notFound(ctx, 'Category not found');
  const name = str(ctx.body.name);
  const errors = categoryNameErrors(name, id);
  if (errors.length) return categoriesPage(ctx, errors);
  db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(name, id);
  ctx.flash('success', 'Category renamed.');
  ctx.redirect('/admin/categories');
});
route('POST', '/admin/categories/:id/delete', (ctx) => {
  const id = Number(ctx.params.id);
  const c = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!c) return notFound(ctx, 'Category not found');
  const n = db.prepare('SELECT COUNT(*) AS n FROM products WHERE category_id = ?').get(id).n;
  if (n > 0) return categoriesPage(ctx, [`"${c.name}" still has ${n} product${n === 1 ? '' : 's'} (including hidden ones). Move them to another category first.`]);
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  ctx.flash('success', `Category "${c.name}" removed.`);
  ctx.redirect('/admin/categories');
});

// ---------- KAN-32 Stock ----------
function stockPage(ctx, errors = []) {
  const s = getSettings();
  const low = db.prepare('SELECT * FROM products WHERE hidden = 0 AND stock < ? ORDER BY stock, name').all(s.lowStockLimit);
  const all = db.prepare('SELECT * FROM products ORDER BY name').all();
  const row = (p) => `<tr data-testid="stock-row"><td>${h(p.name)}${p.hidden ? ' <small>(hidden)</small>' : ''}</td><td>${p.stock === 0 ? '<span class="badge badge-out">0</span>' : p.stock}</td>
    <td><form method="post" action="/admin/stock/${p.id}" class="inline">${csrfField(ctx)}
      <input name="stock" value="${p.stock}" inputmode="numeric" size="5" aria-label="Stock for ${h(p.name)}"><button class="btn btn-small">Save</button></form></td></tr>`;
  page(ctx, 'Stock', `
<h1>Stock</h1>
${errorsBox(errors)}
<h2>Low stock (below ${s.lowStockLimit})</h2>
${low.length ? `<table class="table"><thead><tr><th>Product</th><th>Stock</th><th>Update</th></tr></thead><tbody>${low.map(row).join('')}</tbody></table>` : '<p>No products are low on stock.</p>'}
<h2>All products</h2>
<table class="table"><thead><tr><th>Product</th><th>Stock</th><th>Update</th></tr></thead><tbody>${all.map(row).join('')}</tbody></table>`, errors.length ? 400 : 200);
}

route('GET', '/admin/stock', (ctx) => stockPage(ctx));
route('POST', '/admin/stock/:id', (ctx) => {
  const p = getProduct(ctx);
  if (!p) return notFound(ctx, 'Product not found');
  const stock = parseWholeNumber(ctx.body.stock);
  if (stock === null) return stockPage(ctx, [`Stock for "${p.name}" must be a whole number of 0 or more. Nothing was changed.`]);
  db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(stock, p.id);
  ctx.flash('success', `Stock for "${p.name}" set to ${stock}.`);
  ctx.redirect('/admin/stock');
});

// ---------- KAN-33 Orders ----------
route('GET', '/admin/orders', (ctx) => {
  const status = STATUSES.includes(ctx.query.get('status')) ? ctx.query.get('status') : '';
  const from = /^\d{4}-\d{2}-\d{2}$/.test(ctx.query.get('from') || '') ? ctx.query.get('from') : '';
  const to = /^\d{4}-\d{2}-\d{2}$/.test(ctx.query.get('to') || '') ? ctx.query.get('to') : '';
  const where = ['1=1'];
  const args = [];
  if (status) { where.push('o.status = ?'); args.push(status); }
  if (from) { where.push('date(o.created_at) >= ?'); args.push(from); }
  if (to) { where.push('date(o.created_at) <= ?'); args.push(to); }
  const total = db.prepare(`SELECT COUNT(*) n FROM orders o WHERE ${where.join(' AND ')}`).get(...args).n;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pg = Math.min(Math.max(1, parseWholeNumber(ctx.query.get('page') || '1') || 1), pages);
  const orders = db.prepare(`SELECT o.* FROM orders o WHERE ${where.join(' AND ')} ORDER BY o.id DESC LIMIT ? OFFSET ?`).all(...args, PAGE_SIZE, (pg - 1) * PAGE_SIZE);
  page(ctx, 'Orders', `
<h1>Orders</h1>
<form method="get" action="/admin/orders" class="filters card">
  <label>Status <select name="status"><option value="">All</option>${STATUSES.map((s) => `<option ${s === status ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
  <label>From <input type="date" name="from" value="${h(from)}"></label>
  <label>To <input type="date" name="to" value="${h(to)}"></label>
  <button class="btn btn-small">Filter</button> <a href="/admin/orders">Clear</a>
</form>
${orders.length ? `<table class="table"><thead><tr><th>Order</th><th>Date (UTC)</th><th>Customer</th><th>Phone</th><th>Total (cash)</th><th>Status</th></tr></thead><tbody>
${orders.map((o) => `<tr data-testid="admin-order-row"><td><a href="/admin/orders/${o.id}">${h(o.number)}</a></td><td>${h(o.created_at.slice(0, 16))}</td><td>${h(o.customer_name)}</td><td>${h(o.phone)}</td><td>${money(o.total_cents)}</td><td>${statusBadge(o.status)}</td></tr>`).join('')}
</tbody></table>` : '<p>No orders match.</p>'}
${pager(ctx, pg, pages)}`);
});

route('GET', '/admin/orders/:id', (ctx) => {
  const o = db.prepare('SELECT o.*, u.email FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?').get(Number(ctx.params.id));
  if (!o) return notFound(ctx, 'Order not found');
  const items = orderItems(o.id);
  const hist = orderHistory(o.id);
  const next = TRANSITIONS[o.status] || [];
  page(ctx, `Order ${o.number}`, `
<h1>Order ${h(o.number)} ${statusBadge(o.status)}</h1>
<div class="two-col">
  <section class="card">
    <h2>Customer</h2>
    <p>${h(o.customer_name)} · ${h(o.email)}<br>Phone: <strong>${h(o.phone)}</strong></p>
    <p>${addressLine(o)}${o.notes ? `<br><small>${h(o.notes)}</small>` : ''}</p>
    <h2>Items</h2>
    <table class="table"><thead><tr><th>Item</th><th>Seller</th><th>Price</th><th>Qty</th><th>Total</th></tr></thead><tbody>
    ${items.map((i) => `<tr data-testid="admin-order-item"><td>${h(i.name)}</td><td>${i.seller_id ? `${h(i.shop_name)} ${i.seller_ready_at ? '<span class="badge badge-in">Ready</span>' : '<span class="badge badge-low">Preparing</span>'}` : 'EShop'}</td><td>${money(i.price_cents)}</td><td>${i.qty}</td><td>${money(i.price_cents * i.qty)}</td></tr>`).join('')}
    </tbody></table>
    <p>Subtotal ${money(o.subtotal_cents)} · Delivery ${o.delivery_cents ? money(o.delivery_cents) : 'Free'}</p>
    <p class="grand">Cash to collect: <strong data-testid="cash-to-collect">${money(o.total_cents)}</strong></p>
  </section>
  <section class="card">
    <h2>Update status</h2>
    ${next.length ? next.map((s) => `<form method="post" action="/admin/orders/${o.id}/status" class="inline">${csrfField(ctx)}
      <input type="hidden" name="to" value="${s}"><button class="btn ${s === 'Cancelled' ? 'btn-danger' : ''}">Mark as ${s}</button></form>`).join(' ') : '<p>This order is final; its status can no longer change.</p>'}
    <h2>Status history</h2>
    <ol class="history">${hist.map((x) => `<li>${h(x.status)} <small>${h(x.changed_at)} UTC · by ${h(x.by_name || 'system')}${x.by_role === 'admin' ? ' (admin)' : ''}</small></li>`).join('')}</ol>
  </section>
</div>`);
});

route('POST', '/admin/orders/:id/status', (ctx) => {
  const id = Number(ctx.params.id);
  const to = str(ctx.body.to);
  if (!STATUSES.includes(to)) { ctx.flash('error', 'Unknown status.'); return ctx.redirect(`/admin/orders/${id}`); }
  const r = changeStatus(id, to, ctx.user.id);
  if (r.error === 'Order not found.') return notFound(ctx, 'Order not found');
  ctx.flash(r.ok ? 'success' : 'error', r.ok ? `Order marked as ${to}.` : r.error);
  ctx.redirect(`/admin/orders/${id}`);
});

// ---------- KAN-34 Customers ----------
route('GET', '/admin/customers', (ctx) => {
  const q = str(ctx.query.get('q'));
  const args = [];
  let where = "u.role = 'customer'";
  if (q) {
    where += " AND (lower(u.name) LIKE ? ESCAPE '\\' OR lower(u.email) LIKE ? ESCAPE '\\' OR u.phone LIKE ? ESCAPE '\\')";
    const like = `%${q.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
    args.push(like, like, like);
  }
  const rows = db.prepare(`SELECT u.id, u.name, u.email, u.phone, u.created_at, COUNT(o.id) AS orders FROM users u
    LEFT JOIN orders o ON o.user_id = u.id WHERE ${where} GROUP BY u.id ORDER BY u.id DESC LIMIT 200`).all(...args);
  page(ctx, 'Customers', `
<h1>Customers</h1>
<form method="get" action="/admin/customers" class="filters card" role="search">
  <label>Search <input type="search" name="q" value="${h(q)}" placeholder="Name, email or phone"></label><button class="btn btn-small">Search</button>
</form>
${rows.length ? `<table class="table"><thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Signed up (UTC)</th><th>Orders</th></tr></thead><tbody>
${rows.map((u) => `<tr data-testid="customer-row"><td><a href="/admin/customers/${u.id}">${h(u.name)}</a></td><td>${h(u.email)}</td><td>${h(u.phone)}</td><td>${h(u.created_at.slice(0, 10))}</td><td>${u.orders}</td></tr>`).join('')}
</tbody></table>` : '<p>No customers found.</p>'}`);
});

route('GET', '/admin/customers/:id', (ctx) => {
  const u = db.prepare("SELECT id, name, email, phone, created_at FROM users WHERE id = ? AND role = 'customer'").get(Number(ctx.params.id));
  if (!u) return notFound(ctx, 'Customer not found');
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC').all(u.id);
  page(ctx, u.name, `
<h1>${h(u.name)}</h1>
<p>${h(u.email)} · ${h(u.phone || 'no phone')} · signed up ${h(u.created_at.slice(0, 10))}</p>
<h2>Orders</h2>
${orders.length ? `<table class="table"><thead><tr><th>Order</th><th>Date (UTC)</th><th>Total</th><th>Status</th></tr></thead><tbody>
${orders.map((o) => `<tr><td><a href="/admin/orders/${o.id}">${h(o.number)}</a></td><td>${h(o.created_at.slice(0, 16))}</td><td>${money(o.total_cents)}</td><td>${statusBadge(o.status)}</td></tr>`).join('')}
</tbody></table>` : '<p>No orders yet.</p>'}`);
});

// ---------- Store settings (delivery fee, free-delivery threshold, low-stock limit) ----------
function settingsPage(ctx, errors = [], v = null) {
  const s = getSettings();
  const val = v || { fee: centsToInput(s.deliveryFee), free: centsToInput(s.freeThreshold), low: s.lowStockLimit, currency: s.currency };
  page(ctx, 'Settings', `
<h1>Store settings</h1>
${errorsBox(errors)}
<form method="post" action="/admin/settings" class="card form" novalidate>
  ${csrfField(ctx)}
  <label>Delivery fee <input name="fee" inputmode="decimal" value="${h(val.fee)}"></label>
  <label>Free delivery from (order subtotal, 0 = never free) <input name="free" inputmode="decimal" value="${h(val.free)}"></label>
  <label>Low-stock limit <input name="low" inputmode="numeric" value="${h(val.low)}"></label>
  <label>Currency symbol <input name="currency" value="${h(val.currency)}" maxlength="4"></label>
  <button class="btn">Save settings</button>
</form>`, errors.length ? 400 : 200);
}

route('GET', '/admin/settings', (ctx) => settingsPage(ctx));
route('POST', '/admin/settings', (ctx) => {
  const fee = parseMoney(ctx.body.fee);
  const free = parseMoney(ctx.body.free);
  const low = parseWholeNumber(ctx.body.low);
  const currency = str(ctx.body.currency);
  const errors = [];
  if (fee === null) errors.push('Delivery fee must be a number of 0 or more.');
  if (free === null) errors.push('Free delivery amount must be a number of 0 or more.');
  if (low === null) errors.push('Low-stock limit must be a whole number.');
  if (!currency || currency.length > 4) errors.push('Currency symbol must be 1–4 characters.');
  if (errors.length) return settingsPage(ctx, errors, { fee: ctx.body.fee, free: ctx.body.free, low: ctx.body.low, currency });
  setSetting('delivery_fee_cents', fee);
  setSetting('free_delivery_threshold_cents', free);
  setSetting('low_stock_limit', low);
  setSetting('currency', currency);
  ctx.flash('success', 'Settings saved.');
  ctx.redirect('/admin/settings');
});

module.exports = {};
