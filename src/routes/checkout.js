// Epic KAN-14 Checkout & Orders (cash on delivery): KAN-24 checkout address,
// KAN-25 place order, KAN-26 confirmation email, KAN-27 order history, KAN-28 cancel.
const { db, transaction, VISIBLE } = require('../db');
const { route, requireLogin, notFound } = require('../app');
const { h, money, csrfField, errorsBox } = require('../views');
const { str, normalizePhone, isPhone, validateAddress } = require('../validate');
const { loadCart } = require('../cart');
const { randomToken } = require('../security');
const { sendMail } = require('../mailer');
const { addressFields, addressLine, saveAddress } = require('./accounts');
const { CUSTOMER_CAN_CANCEL, changeStatus, orderItems, orderHistory } = require('../orders');
const { BASE_URL } = require('../config');

const statusBadge = (s) => `<span class="badge status-${h(s.toLowerCase())}" data-testid="order-status">${h(s)}</span>`;

function checkoutPage(ctx, { errors = [], values = {} } = {}) {
  const cart = loadCart(ctx.cartKey());
  if (!cart.availableCount) return ctx.redirect('/cart');
  if (cart.hasUnavailable) {
    ctx.flash('error', 'Some items in your cart are no longer available. Please remove them first.');
    return ctx.redirect('/cart');
  }
  const addresses = db.prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id').all(ctx.user.id);
  const chosen = values.address_id ?? (addresses[0] ? String(addresses[0].id) : 'new');
  const lines = cart.lines.map((l) => `<tr><td>${h(l.name)}</td><td>${l.qty}</td><td>${money(l.lineCents)}</td></tr>`).join('');
  ctx.render('Checkout', `
<h1>Checkout</h1>
${cart.notices.map((n) => `<div class="alert alert-info" role="status">${h(n)}</div>`).join('')}
${errorsBox(errors)}
<form method="post" action="/checkout" class="checkout" novalidate>
  ${csrfField(ctx)}
  <input type="hidden" name="nonce" value="${h(values.nonce || randomToken(16))}">
  <section class="card">
    <h2>1. Delivery address</h2>
    ${addresses.map((a) => `
      <label class="check"><input type="radio" name="address_id" value="${a.id}" ${chosen === String(a.id) ? 'checked' : ''}>
        ${addressLine(a)} ${a.is_default ? '<span class="badge badge-in">Default</span>' : ''}</label>`).join('')}
    <label class="check"><input type="radio" name="address_id" value="new" ${chosen === 'new' ? 'checked' : ''}> Use a new address</label>
    <fieldset class="new-address">
      <legend>New address</legend>
      ${addressFields(values)}
      <label class="check"><input type="checkbox" name="save_address" value="1" ${values.save_address ? 'checked' : ''}> Save this address to my account</label>
    </fieldset>
  </section>
  <section class="card">
    <h2>2. Phone number</h2>
    <label>Phone for the delivery driver <input type="tel" name="phone" value="${h(values.phone ?? ctx.user.phone)}" required placeholder="+970591234567"></label>
  </section>
  <section class="card summary" data-testid="order-summary">
    <h2>3. Order summary</h2>
    <table class="table"><thead><tr><th>Item</th><th>Qty</th><th>Total</th></tr></thead><tbody>${lines}</tbody></table>
    <p>Subtotal <span>${money(cart.subtotal)}</span></p>
    <p>Delivery fee <span>${cart.freeDelivery ? 'Free delivery' : money(cart.delivery)}</span></p>
    <p class="grand">Total to pay <span data-testid="checkout-total">${money(cart.total)}</span></p>
    <p><strong>Payment: Cash on delivery</strong></p>
    <button type="submit" class="btn">Place order</button>
  </section>
</form>`, { status: errors.length ? 400 : 200 });
}

route('GET', '/checkout', (ctx) => {
  if (!ctx.user) {
    ctx.flash('info', 'Please log in or create an account to check out. Your cart will be kept.');
    return ctx.redirect('/login?next=/checkout');
  }
  return checkoutPage(ctx);
});

route('POST', '/checkout', (ctx) => {
  if (!requireLogin(ctx)) return;
  const userId = ctx.user.id;
  const nonce = str(ctx.body.nonce).slice(0, 64);
  if (!nonce) return ctx.redirect('/checkout');
  const idemKey = `${userId}:${nonce}`;
  const already = db.prepare('SELECT number FROM orders WHERE idempotency_key = ?').get(idemKey);
  if (already) return ctx.redirect(`/order-confirmation/${already.number}`);

  const values = { ...ctx.body };
  const errors = [];
  const phone = normalizePhone(ctx.body.phone);
  if (!phone) errors.push('Please enter a phone number for the delivery driver.');
  else if (!isPhone(phone)) errors.push('Phone number format is not valid. Use 7–15 digits, optionally starting with +.');

  let address;
  if (ctx.body.address_id && ctx.body.address_id !== 'new') {
    address = db.prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?').get(Number(ctx.body.address_id), userId);
    if (!address) errors.push('Please choose a delivery address.');
  } else {
    const v = validateAddress(ctx.body);
    errors.push(...v.errors);
    address = v.address;
  }
  if (errors.length) return checkoutPage(ctx, { errors, values });

  const result = transaction(() => {
    const again = db.prepare('SELECT number FROM orders WHERE idempotency_key = ?').get(idemKey);
    if (again) return { number: again.number };
    const items = db.prepare(`SELECT ci.product_id, ci.qty, p.name, p.price_cents, p.stock, p.seller_id, CASE WHEN ${VISIBLE} THEN 0 ELSE 1 END AS hidden
      FROM cart_items ci JOIN products p ON p.id = ci.product_id WHERE ci.cart_key = ?`).all(`u:${userId}`);
    if (!items.length) return { error: 'Your cart is empty.' };
    const problems = items.filter((i) => i.hidden || i.stock < i.qty);
    if (problems.length) {
      return {
        error: problems.map((i) => (i.hidden || i.stock === 0
          ? `"${i.name}" is now out of stock. Please remove it from your cart.`
          : `Only ${i.stock} of "${i.name}" left. Please lower the quantity.`)).join(' '),
      };
    }
    const cart = loadCart(`u:${userId}`);
    const info = db.prepare(`INSERT INTO orders (user_id, customer_name, phone, city, area, street, building, notes,
      subtotal_cents, delivery_cents, total_cents, idempotency_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(userId, ctx.user.name, phone, address.city, address.area, address.street, address.building, address.notes || '',
        cart.subtotal, cart.delivery, cart.total, idemKey);
    const orderId = Number(info.lastInsertRowid);
    const number = `ES${100000 + orderId}`;
    db.prepare('UPDATE orders SET number = ? WHERE id = ?').run(number, orderId);
    for (const i of items) {
      db.prepare('INSERT INTO order_items (order_id, product_id, name, price_cents, qty, seller_id) VALUES (?, ?, ?, ?, ?, ?)')
        .run(orderId, i.product_id, i.name, i.price_cents, i.qty, i.seller_id);
      db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(i.qty, i.product_id);
    }
    db.prepare("INSERT INTO order_status_history (order_id, status, changed_by) VALUES (?, 'New', ?)").run(orderId, userId);
    db.prepare('DELETE FROM cart_items WHERE cart_key = ?').run(`u:${userId}`);
    if ((!ctx.body.address_id || ctx.body.address_id === 'new') && ctx.body.save_address === '1') saveAddress(userId, address, false);
    if (!ctx.user.phone) db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(phone, userId);
    return { number, orderId, created: true, cart, items };
  });

  if (result.error) {
    ctx.flash('error', result.error);
    return ctx.redirect('/cart');
  }
  if (result.created) {
    const lines = result.items.map((i) => `- ${i.name} x ${i.qty} = ${money(i.price_cents * i.qty)}`).join('\n');
    sendMail({
      to: ctx.user.email,
      subject: `Your EShop order ${result.number}`,
      text: `Hello ${ctx.user.name},\n\nThank you for your order ${result.number}.\n\n${lines}\n\nSubtotal: ${money(result.cart.subtotal)}\nDelivery: ${money(result.cart.delivery)}\nTotal to pay: ${money(result.cart.total)}\nPayment: Cash on delivery\n\nDelivery address: ${address.building}, ${address.street}, ${address.area}, ${address.city}\nPhone: ${phone}\n\nTrack your order: ${BASE_URL}/account/orders/${result.number}`,
    });
  }
  ctx.redirect(`/order-confirmation/${result.number}`);
});

const ownOrder = (ctx) => db.prepare('SELECT * FROM orders WHERE number = ? AND user_id = ?').get(ctx.params.number, ctx.user.id);

route('GET', '/order-confirmation/:number', (ctx) => {
  if (!requireLogin(ctx)) return;
  const o = ownOrder(ctx);
  if (!o) return notFound(ctx, 'Order not found');
  ctx.render('Order placed', `
<div class="card confirmation">
  <h1>Thank you! Your order is placed.</h1>
  <p>Order number: <strong data-testid="order-number">${h(o.number)}</strong></p>
  <p>Total to pay on delivery: <strong>${money(o.total_cents)}</strong></p>
  <p>Payment: Cash on delivery. We've sent a confirmation to your email.</p>
  <p><a class="btn" href="/account/orders/${h(o.number)}">View order</a> <a href="/products">Continue shopping</a></p>
</div>`);
});

route('GET', '/account/orders', (ctx) => {
  if (!requireLogin(ctx)) return;
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC').all(ctx.user.id);
  ctx.render('My orders', `
<h1>My orders</h1>
${orders.length ? `<table class="table"><thead><tr><th>Order</th><th>Date</th><th>Total</th><th>Status</th></tr></thead><tbody>
${orders.map((o) => `<tr data-testid="order-row"><td><a href="/account/orders/${h(o.number)}">${h(o.number)}</a></td><td>${h(o.created_at.slice(0, 16))}</td><td>${money(o.total_cents)}</td><td>${statusBadge(o.status)}</td></tr>`).join('')}
</tbody></table>` : "<div class=\"empty\"><p>You haven't placed any orders yet.</p><p><a class=\"btn\" href=\"/products\">Start shopping</a></p></div>"}`);
});

route('GET', '/account/orders/:number', (ctx) => {
  if (!requireLogin(ctx)) return;
  const o = ownOrder(ctx);
  if (!o) return notFound(ctx, 'Order not found');
  const items = orderItems(o.id);
  const hist = orderHistory(o.id);
  ctx.render(`Order ${o.number}`, `
<h1>Order ${h(o.number)} ${statusBadge(o.status)}</h1>
<div class="two-col">
  <section class="card">
    <h2>Items</h2>
    <table class="table"><thead><tr><th>Item</th><th>Price</th><th>Qty</th><th>Total</th></tr></thead><tbody>
    ${items.map((i) => `<tr><td>${h(i.name)}</td><td>${money(i.price_cents)}</td><td>${i.qty}</td><td>${money(i.price_cents * i.qty)}</td></tr>`).join('')}
    </tbody></table>
    <p>Subtotal ${money(o.subtotal_cents)} · Delivery ${o.delivery_cents ? money(o.delivery_cents) : 'Free'} · <strong>Total ${money(o.total_cents)}</strong></p>
    <p>Payment: Cash on delivery</p>
  </section>
  <section class="card">
    <h2>Delivery</h2>
    <p>${addressLine(o)}${o.notes ? `<br><small>${h(o.notes)}</small>` : ''}</p>
    <p>Phone: ${h(o.phone)}</p>
    <h2>Status history</h2>
    <ol class="history">${hist.map((x) => `<li>${h(x.status)} <small>${h(x.changed_at)} UTC</small></li>`).join('')}</ol>
    ${CUSTOMER_CAN_CANCEL.includes(o.status) ? `<a class="btn btn-danger" href="/account/orders/${h(o.number)}/cancel">Cancel order</a>` : ''}
  </section>
</div>`);
});

route('GET', '/account/orders/:number/cancel', (ctx) => {
  if (!requireLogin(ctx)) return;
  const o = ownOrder(ctx);
  if (!o) return notFound(ctx, 'Order not found');
  if (!CUSTOMER_CAN_CANCEL.includes(o.status)) {
    ctx.flash('error', `This order is ${o.status} and can no longer be cancelled.`);
    return ctx.redirect(`/account/orders/${o.number}`);
  }
  ctx.render('Cancel order', `
<div class="card">
  <h1>Cancel order ${h(o.number)}?</h1>
  <p>This can't be undone.</p>
  <form method="post" action="/account/orders/${h(o.number)}/cancel" class="inline">${csrfField(ctx)}<button class="btn btn-danger">Yes, cancel my order</button></form>
  <a href="/account/orders/${h(o.number)}">No, keep it</a>
</div>`);
});

route('POST', '/account/orders/:number/cancel', (ctx) => {
  if (!requireLogin(ctx)) return;
  const o = ownOrder(ctx);
  if (!o) return notFound(ctx, 'Order not found');
  if (!CUSTOMER_CAN_CANCEL.includes(o.status)) {
    ctx.flash('error', `This order is ${o.status} and can no longer be cancelled.`);
    return ctx.redirect(`/account/orders/${o.number}`);
  }
  const r = changeStatus(o.id, 'Cancelled', ctx.user.id);
  ctx.flash(r.ok ? 'success' : 'error', r.ok ? 'Your order was cancelled.' : r.error);
  ctx.redirect(`/account/orders/${o.number}`);
});

module.exports = { statusBadge };
