const { db, getSettings, VISIBLE } = require('./db');

// Reads a cart and works out what can be bought and what it costs.
// Also clamps quantities above the current stock and records price changes.
function loadCart(cartKey) {
  const settings = getSettings();
  const rows = db.prepare(`SELECT ci.product_id, ci.qty, ci.price_seen_cents, p.name, p.price_cents, p.stock, CASE WHEN ${VISIBLE} THEN 0 ELSE 1 END AS hidden, p.images
    FROM cart_items ci JOIN products p ON p.id = ci.product_id WHERE ci.cart_key = ? ORDER BY p.name`).all(cartKey);
  const notices = [];
  const lines = [];
  for (const r of rows) {
    const available = !r.hidden && r.stock > 0;
    let qty = r.qty;
    if (available && qty > r.stock) {
      qty = r.stock;
      db.prepare('UPDATE cart_items SET qty = ? WHERE cart_key = ? AND product_id = ?').run(qty, cartKey, r.product_id);
      notices.push(`Only ${r.stock} of "${r.name}" left in stock, so we lowered the quantity.`);
    }
    const priceChanged = available && r.price_seen_cents !== r.price_cents;
    if (priceChanged) {
      notices.push(`The price of "${r.name}" was updated.`);
      db.prepare('UPDATE cart_items SET price_seen_cents = ? WHERE cart_key = ? AND product_id = ?').run(r.price_cents, cartKey, r.product_id);
    }
    lines.push({
      productId: r.product_id,
      name: r.name,
      images: r.images,
      qty,
      stock: r.stock,
      unitCents: r.price_cents,
      lineCents: available ? r.price_cents * qty : 0,
      available,
      priceChanged,
    });
  }
  const subtotal = lines.reduce((sum, l) => sum + l.lineCents, 0);
  const freeDelivery = subtotal > 0 && settings.freeThreshold > 0 && subtotal >= settings.freeThreshold;
  const delivery = subtotal === 0 || freeDelivery ? 0 : settings.deliveryFee;
  return {
    lines,
    notices,
    subtotal,
    delivery,
    freeDelivery,
    total: subtotal + delivery,
    hasUnavailable: lines.some((l) => !l.available),
    availableCount: lines.filter((l) => l.available).length,
  };
}

// Moves a guest cart into the logged-in customer's cart, adding quantities
// together but never above the available stock.
function mergeCarts(fromKey, toKey) {
  const items = db.prepare('SELECT product_id, qty, price_seen_cents FROM cart_items WHERE cart_key = ?').all(fromKey);
  for (const it of items) {
    const p = db.prepare('SELECT stock FROM products WHERE id = ?').get(it.product_id);
    const existing = db.prepare('SELECT qty FROM cart_items WHERE cart_key = ? AND product_id = ?').get(toKey, it.product_id);
    const wanted = (existing ? existing.qty : 0) + it.qty;
    const qty = Math.max(1, p && p.stock > 0 ? Math.min(wanted, p.stock) : wanted);
    db.prepare(`INSERT INTO cart_items (cart_key, product_id, qty, price_seen_cents) VALUES (?, ?, ?, ?)
      ON CONFLICT(cart_key, product_id) DO UPDATE SET qty = excluded.qty`).run(toKey, it.product_id, qty, it.price_seen_cents);
  }
  db.prepare('DELETE FROM cart_items WHERE cart_key = ?').run(fromKey);
}

module.exports = { loadCart, mergeCarts };
