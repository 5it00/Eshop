// Epic KAN-12 Product Catalog: KAN-16 browse by category, KAN-17 search,
// KAN-18 filter and sort, KAN-19 product details.
// Epic KAN-13 Shopping Cart: KAN-20 add, KAN-21 change/remove, KAN-22 totals,
// KAN-23 keep cart (see cart.js mergeCarts and the session cart key).
const { db, getSettings, VISIBLE } = require('../db');
const { route, notFound } = require('../app');
const { h, money, csrfField, errorsBox, productImage, stockLabel, pager } = require('../views');
const { str, parseMoney, parseWholeNumber } = require('../validate');
const { loadCart } = require('../cart');
const { PAGE_SIZE } = require('../config');

function productCard(ctx, p, lowLimit) {
  return `
<li class="card product" data-testid="product-card">
  <a href="/product/${p.id}"><img src="${h(productImage(p))}" alt="${h(p.name)}" loading="lazy" width="320" height="220"></a>
  <h3><a href="/product/${p.id}">${h(p.name)}</a></h3>
  <p class="price">${money(p.price_cents)}</p>
  ${stockLabel(p, lowLimit)}
  <form method="post" action="/cart/add">
    ${csrfField(ctx)}<input type="hidden" name="product_id" value="${p.id}">
    <button type="submit" class="btn btn-small" ${p.stock <= 0 ? 'disabled' : ''}>Add to cart</button>
  </form>
</li>`;
}

function shopsSection() {
  const shops = db.prepare(`SELECT s.id, s.shop_name, s.description, (SELECT COUNT(*) FROM products p WHERE p.seller_id = s.id AND ${VISIBLE}) AS n
    FROM sellers s WHERE s.status = 'approved' ORDER BY s.shop_name`).all();
  if (!shops.length) return '';
  return `<h2>Shops</h2>
<ul class="categories plain" data-testid="shop-list">
  ${shops.map((s) => `<li><a class="card tile" href="/shop/${s.id}"><strong>${h(s.shop_name)}</strong><span>${s.n} product${s.n === 1 ? '' : 's'}</span></a></li>`).join('')}
</ul>`;
}

route('GET', '/', (ctx) => {
  const s = getSettings();
  const cats = db.prepare(`SELECT c.id, c.name, COUNT(p.id) AS n FROM categories c
    LEFT JOIN products p ON p.category_id = c.id AND ${VISIBLE} GROUP BY c.id ORDER BY c.name`).all();
  const newest = db.prepare(`SELECT p.* FROM products p WHERE ${VISIBLE} ORDER BY p.created_at DESC, p.id DESC LIMIT 8`).all();
  ctx.render('Home', `
<section class="hero">
  <h1>Welcome to EShop</h1>
  <p>Order online, pay cash on delivery.${s.freeThreshold > 0 ? ` Free delivery on orders over ${money(s.freeThreshold)}.` : ''}</p>
</section>
<h2>Categories</h2>
<ul class="categories plain" data-testid="category-list">
  ${cats.map((c) => `<li><a class="card tile" href="/category/${c.id}"><strong>${h(c.name)}</strong><span>${c.n} product${c.n === 1 ? '' : 's'}</span></a></li>`).join('') || '<li>No categories yet.</li>'}
</ul>
${shopsSection()}
<h2>New arrivals</h2>
<ul class="products plain">${newest.map((p) => productCard(ctx, p, s.lowStockLimit)).join('')}</ul>
<p><a class="btn" href="/products">See all products</a></p>`);
});

function listing(ctx, category) {
  const s = getSettings();
  const q = ctx.query;
  const search = str(q.get('q'));
  if (q.has('q') && !search && !category) {
    // Empty search: nothing is searched. Send the shopper back where they were.
    const back = ctx.req.headers.referer;
    let path = '/products';
    try { const u = new URL(back); if (u.host === ctx.req.headers.host && u.pathname !== '/products') path = u.pathname + u.search; } catch { /* no referer */ }
    return ctx.redirect(path);
  }
  const errors = [];
  const where = [VISIBLE];
  const args = [];
  if (category) { where.push('p.category_id = ?'); args.push(category.id); }
  if (search) { where.push("lower(p.name) LIKE ? ESCAPE '\\'"); args.push(`%${search.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`); }

  const minRaw = str(q.get('min'));
  const maxRaw = str(q.get('max'));
  const min = minRaw ? parseMoney(minRaw) : null;
  const max = maxRaw ? parseMoney(maxRaw) : null;
  let priceOk = true;
  if ((minRaw && min === null) || (maxRaw && max === null)) { errors.push('Prices must be numbers, like 10 or 12.50.'); priceOk = false; }
  else if (min !== null && max !== null && min > max) { errors.push("The minimum price can't be higher than the maximum price. The price filter was not applied."); priceOk = false; }
  if (priceOk && min !== null) { where.push('p.price_cents >= ?'); args.push(min); }
  if (priceOk && max !== null) { where.push('p.price_cents <= ?'); args.push(max); }
  const inStock = q.get('instock') === '1';
  if (inStock) where.push('p.stock > 0');

  const sorts = { newest: 'p.created_at DESC, p.id DESC', price_asc: 'p.price_cents ASC, p.id', price_desc: 'p.price_cents DESC, p.id' };
  const sort = sorts[q.get('sort')] ? q.get('sort') : 'newest';
  const whereSql = where.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) AS n FROM products p WHERE ${whereSql}`).get(...args).n;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, parseWholeNumber(q.get('page') || '1') || 1), totalPages);
  const rows = db.prepare(`SELECT p.* FROM products p WHERE ${whereSql} ORDER BY ${sorts[sort]} LIMIT ? OFFSET ?`)
    .all(...args, PAGE_SIZE, (page - 1) * PAGE_SIZE);

  const filtersUsed = Boolean(minRaw || maxRaw || inStock);
  let empty = '';
  if (!rows.length) {
    if (search) empty = `<div class="empty"><p>No results for '${h(search)}'.</p><p><a href="/products">See all products</a></p></div>`;
    else if (filtersUsed) empty = `<div class="empty"><p>No products match your filters.</p><p><a class="btn" href="${h(ctx.url.pathname)}">Clear filters</a></p></div>`;
    else if (category) empty = '<div class="empty"><p>No products in this category yet.</p></div>';
    else empty = '<div class="empty"><p>No products yet.</p></div>';
  }

  const title = category ? category.name : search ? `Search: ${search}` : 'All products';
  const sel = (v) => (sort === v ? 'selected' : '');
  ctx.render(title, `
<h1>${h(title)}</h1>
${errorsBox(errors)}
<form method="get" action="${h(ctx.url.pathname)}" class="filters card" aria-label="Filter and sort">
  ${search ? `<input type="hidden" name="q" value="${h(search)}">` : ''}
  <label>Sort by
    <select name="sort">
      <option value="newest" ${sel('newest')}>Newest</option>
      <option value="price_asc" ${sel('price_asc')}>Price: low to high</option>
      <option value="price_desc" ${sel('price_desc')}>Price: high to low</option>
    </select>
  </label>
  <label>Min price <input name="min" inputmode="decimal" size="6" value="${h(minRaw)}"></label>
  <label>Max price <input name="max" inputmode="decimal" size="6" value="${h(maxRaw)}"></label>
  <label class="check"><input type="checkbox" name="instock" value="1" ${inStock ? 'checked' : ''}> In stock only</label>
  <button type="submit" class="btn btn-small">Apply</button>
  ${filtersUsed || q.has('sort') ? `<a href="${h(ctx.url.pathname)}${search ? `?q=${encodeURIComponent(search)}` : ''}">Clear filters</a>` : ''}
</form>
<p class="muted" data-testid="result-count">${total} product${total === 1 ? '' : 's'}</p>
${empty || `<ul class="products plain">${rows.map((p) => productCard(ctx, p, s.lowStockLimit)).join('')}</ul>`}
${pager(ctx, page, totalPages)}`);
}

route('GET', '/products', (ctx) => listing(ctx, null));
route('GET', '/category/:id', (ctx) => {
  const c = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(ctx.params.id));
  return c ? listing(ctx, c) : notFound(ctx, 'Category not found');
});

route('GET', '/product/:id', (ctx) => {
  const p = db.prepare(`SELECT p.*, c.name AS category, s.shop_name FROM products p JOIN categories c ON c.id = p.category_id
    LEFT JOIN sellers s ON s.id = p.seller_id WHERE p.id = ? AND ${VISIBLE}`).get(Number(ctx.params.id));
  if (!p) return notFound(ctx, 'Product not found');
  const s = getSettings();
  const images = String(p.images).split('\n').map((x) => x.trim()).filter(Boolean);
  const pics = images.length ? images : ['/img/placeholder.svg'];
  ctx.render(p.name, `
<p class="crumbs"><a href="/">Home</a> › <a href="/category/${p.category_id}">${h(p.category)}</a></p>
<article class="product-detail">
  <div class="gallery">
    ${pics.map((src, i) => `<img src="${h(src)}" alt="${h(p.name)} photo ${i + 1}" width="480" height="330">`).join('')}
  </div>
  <div>
    <h1>${h(p.name)}</h1>
    <p class="price big" data-testid="product-price">${money(p.price_cents)}</p>
    <p data-testid="stock-status">${stockLabel(p, s.lowStockLimit)}</p>
    <p class="sold-by" data-testid="sold-by">Sold by ${p.seller_id ? `<a href="/shop/${p.seller_id}">${h(p.shop_name)}</a>` : 'EShop'}</p>
    <div class="description">${h(p.description).replace(/\n/g, '<br>')}</div>
    <form method="post" action="/cart/add">
      ${csrfField(ctx)}<input type="hidden" name="product_id" value="${p.id}">
      <button type="submit" class="btn" ${p.stock <= 0 ? 'disabled' : ''}>Add to cart</button>
    </form>
  </div>
</article>`);
});

// ---------- Cart ----------
function backTo(ctx, fallback) {
  try {
    const u = new URL(ctx.req.headers.referer);
    if (u.host === ctx.req.headers.host) return u.pathname + u.search;
  } catch { /* ignore */ }
  return fallback;
}

route('POST', '/cart/add', (ctx) => {
  const id = parseWholeNumber(ctx.body.product_id);
  const p = id ? db.prepare(`SELECT p.* FROM products p WHERE p.id = ? AND ${VISIBLE}`).get(id) : null;
  if (!p) { ctx.flash('error', 'That product is not available.'); return ctx.redirect(backTo(ctx, '/products')); }
  const key = ctx.cartKey();
  const existing = db.prepare('SELECT qty FROM cart_items WHERE cart_key = ? AND product_id = ?').get(key, p.id);
  const wanted = (existing ? existing.qty : 0) + 1;
  if (p.stock <= 0) {
    ctx.flash('error', `"${p.name}" is out of stock.`);
  } else if (wanted > p.stock) {
    ctx.flash('error', `Only ${p.stock} left in stock.`);
  } else {
    db.prepare(`INSERT INTO cart_items (cart_key, product_id, qty, price_seen_cents) VALUES (?, ?, 1, ?)
      ON CONFLICT(cart_key, product_id) DO UPDATE SET qty = qty + 1`).run(key, p.id, p.price_cents);
    ctx.flash('success', `Added "${p.name}" to your cart.`);
  }
  ctx.redirect(backTo(ctx, '/cart'));
});

route('POST', '/cart/update', (ctx) => {
  const id = parseWholeNumber(ctx.body.product_id);
  const qty = parseWholeNumber(ctx.body.qty);
  const key = ctx.cartKey();
  const line = id ? db.prepare(`SELECT ci.qty, p.stock, p.name FROM cart_items ci JOIN products p ON p.id = ci.product_id
    WHERE ci.cart_key = ? AND ci.product_id = ?`).get(key, id) : null;
  if (!line) return ctx.redirect('/cart');
  if (qty === null) {
    ctx.flash('error', 'Quantity must be a whole number.');
  } else if (qty === 0) {
    db.prepare('DELETE FROM cart_items WHERE cart_key = ? AND product_id = ?').run(key, id);
    ctx.flash('success', `Removed "${line.name}" from your cart.`);
  } else if (qty > line.stock) {
    if (line.stock > 0) db.prepare('UPDATE cart_items SET qty = ? WHERE cart_key = ? AND product_id = ?').run(line.stock, key, id);
    ctx.flash('error', `Only ${line.stock} left in stock.`);
  } else {
    db.prepare('UPDATE cart_items SET qty = ? WHERE cart_key = ? AND product_id = ?').run(qty, key, id);
  }
  ctx.redirect('/cart');
});

route('POST', '/cart/remove', (ctx) => {
  const id = parseWholeNumber(ctx.body.product_id);
  if (id) db.prepare('DELETE FROM cart_items WHERE cart_key = ? AND product_id = ?').run(ctx.cartKey(), id);
  ctx.flash('success', 'Item removed from your cart.');
  ctx.redirect('/cart');
});

route('GET', '/cart', (ctx) => {
  const cart = loadCart(ctx.cartKey());
  const s = getSettings();
  if (!cart.lines.length) {
    return ctx.render('Your cart', '<h1>Your cart</h1><div class="empty"><p>Your cart is empty.</p><p><a class="btn" href="/products">Continue shopping</a></p></div>');
  }
  const rows = cart.lines.map((l) => `
  <tr class="${l.available ? '' : 'unavailable'}" data-testid="cart-line">
    <td><a href="/product/${l.productId}">${h(l.name)}</a>${l.available ? '' : ' <span class="badge badge-out">No longer available</span>'}</td>
    <td>${money(l.unitCents)}</td>
    <td>${l.available ? `
      <form method="post" action="/cart/update" class="inline qty-form">
        ${csrfField(ctx)}<input type="hidden" name="product_id" value="${l.productId}">
        <input type="number" name="qty" value="${l.qty}" min="0" max="${l.stock}" aria-label="Quantity for ${h(l.name)}">
        <button type="submit" class="btn btn-small">Update</button>
      </form>` : '—'}</td>
    <td data-testid="line-total">${l.available ? money(l.lineCents) : '—'}</td>
    <td><form method="post" action="/cart/remove" class="inline">${csrfField(ctx)}<input type="hidden" name="product_id" value="${l.productId}"><button class="link-button danger">Remove</button></form></td>
  </tr>`).join('');
  ctx.render('Your cart', `
<h1>Your cart</h1>
${cart.notices.map((n) => `<div class="alert alert-info" role="status">${h(n)}</div>`).join('')}
<table class="table cart">
  <thead><tr><th>Product</th><th>Price</th><th>Quantity</th><th>Total</th><th></th></tr></thead>
  <tbody>${rows}</tbody>
</table>
<div class="totals card">
  <p>Subtotal <span data-testid="subtotal">${money(cart.subtotal)}</span></p>
  <p>Delivery fee <span data-testid="delivery">${cart.freeDelivery ? 'Free delivery' : money(cart.delivery)}</span></p>
  ${!cart.freeDelivery && s.freeThreshold > 0 && cart.subtotal > 0 ? `<p class="hint">Free delivery on orders of ${money(s.freeThreshold)} or more.</p>` : ''}
  <p class="grand">Total <span data-testid="total">${money(cart.total)}</span></p>
  <p class="hint">Payment: cash on delivery</p>
  ${cart.hasUnavailable ? '<p class="hint">Remove items that are no longer available before checking out.</p>' : ''}
  ${cart.availableCount && !cart.hasUnavailable ? '<a class="btn" href="/checkout">Go to checkout</a>' : ''}
</div>`);
});

module.exports = { productCard };
