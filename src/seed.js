// First-run setup: creates the admin account and some sample products so the
// store isn't empty. Runs automatically when the server starts.
const fs = require('node:fs');
const path = require('node:path');
const { db } = require('./db');
const { hashPassword, randomToken } = require('./security');
const { DB_PATH } = require('./config');

const SAMPLE = {
  Electronics: [
    ['Wireless Earbuds', 4999, 25, 'Bluetooth 5.3 earbuds with a charging case and up to 24 hours of battery.'],
    ['USB-C Charger 30W', 1999, 40, 'Fast charger for phones and tablets.'],
    ['Smart Watch', 8999, 3, 'Tracks steps, heart rate and sleep. Water resistant.'],
    ['Portable Speaker', 3499, 12, 'Small speaker with deep bass and 10 hours of play time.'],
    ['Power Bank 10000mAh', 2599, 0, 'Charge your phone up to three times on the go.'],
    ['Laptop Stand', 2899, 18, 'Aluminium stand that raises your screen to eye level.'],
    ['HDMI Cable 2m', 899, 60, 'High-speed HDMI cable that supports 4K.'],
    ['Wireless Mouse', 1599, 30, 'Quiet clicks and a battery that lasts months.'],
  ],
  'Home & Kitchen': [
    ['Ceramic Mug Set (4)', 2199, 20, 'Four 350 ml mugs, dishwasher safe.'],
    ['Non-stick Frying Pan 28cm', 3299, 9, 'Even heating, suitable for all hob types.'],
    ['Electric Kettle 1.7L', 2999, 14, 'Boils quickly and switches off automatically.'],
    ['Cotton Bath Towel', 1299, 35, 'Soft and absorbent, 70 x 140 cm.'],
    ['Glass Food Containers (5)', 2499, 4, 'Leak-proof lids, safe for the microwave and oven.'],
    ['LED Desk Lamp', 2699, 16, 'Three brightness levels and a USB charging port.'],
    ['Kitchen Knife Set', 4599, 7, 'Five stainless steel knives with a wooden block.'],
    ['Scented Candle', 999, 50, 'Vanilla scent, about 40 hours of burn time.'],
  ],
  Clothing: [
    ['Classic White T-Shirt', 1199, 45, '100% cotton, regular fit.'],
    ['Denim Jacket', 5999, 8, 'Timeless jacket with button front.'],
    ['Running Shoes', 7499, 11, 'Light and cushioned for daily runs.'],
    ['Wool Scarf', 1899, 2, 'Warm, soft scarf for the winter.'],
    ['Baseball Cap', 1099, 27, 'Adjustable strap, one size fits most.'],
    ['Hooded Sweatshirt', 3999, 15, 'Cosy fleece lining and front pocket.'],
    ['Leather Belt', 2299, 19, 'Genuine leather with a metal buckle.'],
    ['Sports Socks (3 pairs)', 899, 0, 'Breathable socks with cushioned soles.'],
  ],
};
// Each sample product has its own picture in public/img/products/<slug>.svg (KAN-49).
const OLD_PLACEHOLDERS = ['/img/electronics.svg', '/img/home.svg', '/img/clothing.svg'];
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const pictureFor = (name) => {
  const rel = `/img/products/${slug(name)}.svg`;
  return fs.existsSync(path.join(__dirname, '..', 'public', rel)) ? rel : '';
};

// Gives sample products that still show an old category placeholder their own
// picture. Photos that an admin or seller set themselves are left alone.
function upgradeSamplePictures() {
  let n = 0;
  for (const p of db.prepare('SELECT id, name, images FROM products').all()) {
    if (!OLD_PLACEHOLDERS.includes(String(p.images).trim())) continue;
    const pic = pictureFor(p.name);
    if (pic) { db.prepare('UPDATE products SET images = ? WHERE id = ?').run(pic, p.id); n += 1; }
  }
  return n;
}

function seed() {
  const notes = [];
  const hasAdmin = db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get();
  if (!hasAdmin) {
    const email = (process.env.ADMIN_EMAIL || 'admin@eshop.local').toLowerCase();
    if (!process.env.ADMIN_PASSWORD && process.env.REQUIRE_ADMIN_PASSWORD === '1') {
      throw new Error('Set the ADMIN_EMAIL and ADMIN_PASSWORD variables before the first start, so you know the admin login.');
    }
    if (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length < 8) {
      throw new Error('ADMIN_PASSWORD must be at least 8 characters.');
    }
    const password = process.env.ADMIN_PASSWORD || randomToken(9);
    db.prepare("INSERT INTO users (name, email, password_hash, role) VALUES ('Store Admin', ?, ?, 'admin')").run(email, hashPassword(password));
    if (!process.env.ADMIN_PASSWORD) {
      const file = path.join(path.dirname(DB_PATH), 'admin-login.txt');
      fs.writeFileSync(file, `EShop admin login (created ${new Date().toISOString()})\nEmail: ${email}\nPassword: ${password}\n\nChange this password after your first login (My account > Change password), then delete this file.\n`);
      notes.push(`Admin account created: ${email} / ${password}`, `(also saved in ${file})`);
    } else {
      notes.push(`Admin account created: ${email} (password from ADMIN_PASSWORD)`);
    }
  }
  const hasCategories = db.prepare('SELECT 1 FROM categories').get();
  if (!hasCategories) {
    let minutes = 0;
    for (const [cat, items] of Object.entries(SAMPLE)) {
      const catId = Number(db.prepare('INSERT INTO categories (name) VALUES (?)').run(cat).lastInsertRowid);
      for (const [name, price, stock, desc] of items) {
        minutes += 7;
        db.prepare(`INSERT INTO products (category_id, name, description, price_cents, stock, images, created_at)
          VALUES (?, ?, ?, ?, ?, ?, datetime('now', ?))`).run(catId, name, desc, price, stock, pictureFor(name), `-${minutes} minutes`);
      }
    }
    db.prepare('INSERT INTO categories (name) VALUES (?)').run('Toys');
    db.prepare("UPDATE products SET hidden = 1 WHERE name = 'Scented Candle'").run();
    notes.push('Sample categories and products added.');
  }
  const upgraded = upgradeSamplePictures();
  if (upgraded) notes.push(`Added pictures to ${upgraded} sample products.`);
  return notes;
}

module.exports = { seed };
