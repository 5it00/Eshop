const { getSettings } = require('./db');

function h(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function money(cents, currency = getSettings().currency) {
  const n = (Number(cents) || 0) / 100;
  return `${currency}${n.toFixed(2)}`;
}

function centsToInput(cents) {
  return ((Number(cents) || 0) / 100).toFixed(2);
}

function csrfField(ctx) {
  return `<input type="hidden" name="_csrf" value="${h(ctx.session.csrf)}">`;
}

function errorsBox(errors) {
  if (!errors || !errors.length) return '';
  return `<div class="alert alert-error" role="alert"><ul>${errors.map((e) => `<li>${h(e)}</li>`).join('')}</ul></div>`;
}

function productImage(p) {
  const first = String(p.images || '').split('\n').map((s) => s.trim()).filter(Boolean)[0];
  return first || '/img/placeholder.svg';
}

function stockLabel(p, lowLimit) {
  if (p.stock <= 0) return '<span class="badge badge-out">Out of stock</span>';
  if (p.stock <= lowLimit) return `<span class="badge badge-low">Only ${p.stock} left</span>`;
  return '<span class="badge badge-in">In stock</span>';
}

function layout(ctx, { title, body, admin = false, seller = false }) {
  const user = ctx.user;
  const flashes = ctx.takeFlash();
  const nav = user
    ? `${user.role === 'admin' ? '<a href="/admin">Admin</a>' : ''}
       ${ctx.sellerStatus() === 'approved' ? '<a href="/seller">My shop</a>' : ''}
       <a href="/account" data-testid="nav-account">${h(user.name)}</a>
       <form method="post" action="/logout" class="inline">${csrfField(ctx)}<button type="submit" class="link-button">Log out</button></form>`
    : '<a href="/login">Log in</a><a href="/signup">Sign up</a>';
  const adminNav = admin
    ? `<nav class="admin-nav" aria-label="Admin">
        <a href="/admin">Dashboard</a><a href="/admin/orders">Orders</a><a href="/admin/products">Products</a>
        <a href="/admin/categories">Categories</a><a href="/admin/stock">Stock</a>
        <a href="/admin/customers">Customers</a><a href="/admin/sellers">Sellers</a><a href="/admin/settings">Settings</a>
      </nav>`
    : '';
  const sellerNav = seller
    ? `<nav class="admin-nav seller-nav" aria-label="Seller">
        <a href="/seller">Dashboard</a><a href="/seller/products">My products</a><a href="/seller/orders">Orders</a>
        <a href="/shop/${ctx.seller() ? ctx.seller().id : ''}">View my shop</a>
      </nav>`
    : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${h(title)} · EShop</title>
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header class="site-header">
  <div class="wrap header-row">
    <a href="/" class="logo">EShop</a>
    <form action="/products" method="get" class="search" role="search">
      <input type="search" name="q" placeholder="Search products" aria-label="Search products" required value="${h(ctx.url.pathname === '/products' ? ctx.query.get('q') || '' : '')}">
      <button type="submit">Search</button>
    </form>
    <nav class="main-nav">
      <a href="/products">Products</a>
      ${!user || (user.role !== 'admin' && !ctx.seller()) ? '<a href="/sell" data-testid="sell-link">Sell on EShop</a>' : ''}
      <a href="/cart" data-testid="cart-link">Cart (<span data-testid="cart-count">${ctx.cartCount()}</span>)</a>
      ${nav}
    </nav>
  </div>
</header>
${adminNav}${sellerNav}
<main class="wrap">
${flashes.map((f) => `<div class="alert alert-${h(f.type)}" role="status">${h(f.message)}</div>`).join('')}
${body}
</main>
<footer class="site-footer"><div class="wrap">EShop · Payment: cash on delivery</div></footer>
</body>
</html>`;
}

function pager(ctx, page, totalPages) {
  if (totalPages <= 1) return '';
  const link = (p) => {
    const q = new URLSearchParams(ctx.query);
    q.set('page', String(p));
    return `${ctx.url.pathname}?${q.toString()}`;
  };
  const parts = [];
  if (page > 1) parts.push(`<a href="${h(link(page - 1))}">← Previous</a>`);
  parts.push(`<span>Page ${page} of ${totalPages}</span>`);
  if (page < totalPages) parts.push(`<a href="${h(link(page + 1))}">Next →</a>`);
  return `<nav class="pager" aria-label="Pages">${parts.join('')}</nav>`;
}

module.exports = { h, money, centsToInput, csrfField, errorsBox, productImage, stockLabel, layout, pager };
