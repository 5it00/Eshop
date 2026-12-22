const { db, transaction } = require('./db');

const STATUSES = ['New', 'Confirmed', 'Shipped', 'Delivered', 'Cancelled'];
const TRANSITIONS = {
  New: ['Confirmed', 'Cancelled'],
  Confirmed: ['Shipped', 'Cancelled'],
  Shipped: ['Delivered'],
  Delivered: [],
  Cancelled: [],
};
const CUSTOMER_CAN_CANCEL = ['New', 'Confirmed'];

function canMove(from, to) {
  return (TRANSITIONS[from] || []).includes(to);
}

// Changes an order's status, puts stock back when it is cancelled, and records who did it.
function changeStatus(orderId, to, byUserId) {
  return transaction(() => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order) return { ok: false, error: 'Order not found.' };
    if (!canMove(order.status, to)) return { ok: false, error: `An order can't move from ${order.status} to ${to}.` };
    db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(to, orderId);
    if (to === 'Cancelled') {
      for (const it of db.prepare('SELECT product_id, qty FROM order_items WHERE order_id = ?').all(orderId)) {
        db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(it.qty, it.product_id);
      }
    }
    db.prepare('INSERT INTO order_status_history (order_id, status, changed_by) VALUES (?, ?, ?)').run(orderId, to, byUserId);
    return { ok: true };
  });
}

function orderItems(orderId) {
  return db.prepare(`SELECT oi.*, s.shop_name FROM order_items oi LEFT JOIN sellers s ON s.id = oi.seller_id
    WHERE oi.order_id = ? ORDER BY oi.id`).all(orderId);
}

function orderHistory(orderId) {
  return db.prepare(`SELECT h.status, h.changed_at, u.name AS by_name, u.role AS by_role FROM order_status_history h
    LEFT JOIN users u ON u.id = h.changed_by WHERE h.order_id = ? ORDER BY h.id`).all(orderId);
}

module.exports = { STATUSES, TRANSITIONS, CUSTOMER_CAN_CANCEL, canMove, changeStatus, orderItems, orderHistory };
