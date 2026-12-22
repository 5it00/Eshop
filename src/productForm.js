// The product form and its checks, shared by the admin panel (KAN-30) and the
// seller dashboard (KAN-38), so both follow exactly the same rules.
const { db } = require('./db');
const { h, centsToInput, csrfField, errorsBox } = require('./views');
const { str, parseMoney, parseWholeNumber } = require('./validate');

function productFormHtml(ctx, { p = {}, errors = [], action, cancelHref, title }) {
  const cats = db.prepare('SELECT * FROM categories ORDER BY name').all();
  return `
<h1>${h(title)}</h1>
${errorsBox(errors)}
${cats.length ? '' : '<div class="alert alert-info">There are no categories yet. The store admin needs to create one first.</div>'}
<form method="post" action="${h(action)}" class="card form" novalidate>
  ${csrfField(ctx)}
  <label>Name <input name="name" value="${h(p.name)}" required maxlength="150"></label>
  <label>Category
    <select name="category_id" required>
      <option value="">Choose a category</option>
      ${cats.map((c) => `<option value="${c.id}" ${String(p.category_id) === String(c.id) ? 'selected' : ''}>${h(c.name)}</option>`).join('')}
    </select>
  </label>
  <label>Price <input name="price" inputmode="decimal" value="${h(p.price ?? (p.price_cents ? centsToInput(p.price_cents) : ''))}" required></label>
  <label>Stock <input name="stock" inputmode="numeric" value="${h(p.stock ?? 0)}" required></label>
  <label>Description <textarea name="description" rows="5" maxlength="5000">${h(p.description)}</textarea></label>
  <label>Photo links (one per line) <textarea name="images" rows="3" placeholder="https://example.com/photo.jpg">${h(p.images)}</textarea></label>
  <p class="hint">Each link must start with https:// or with / for files in the public folder. Leave empty to use a placeholder picture.</p>
  <label class="check"><input type="checkbox" name="hidden" value="1" ${Number(p.hidden) ? 'checked' : ''}> Hidden from the store</label>
  <button type="submit" class="btn">Save product</button> <a href="${h(cancelHref)}">Cancel</a>
</form>`;
}

function readProduct(body) {
  const p = {
    name: str(body.name),
    category_id: str(body.category_id),
    price: str(body.price),
    stock: str(body.stock),
    description: str(body.description),
    images: str(body.images).split(/\r?\n/).map((s) => s.trim()).filter(Boolean).join('\n'),
    hidden: body.hidden === '1' ? 1 : 0,
  };
  const errors = [];
  if (!p.name) errors.push('Name is required.');
  if (p.name.length > 150) errors.push('Name is too long.');
  const cat = parseWholeNumber(p.category_id);
  if (!cat || !db.prepare('SELECT 1 FROM categories WHERE id = ?').get(cat)) errors.push('Please choose a category.');
  const price = parseMoney(p.price);
  if (price === null || price <= 0) errors.push('Price must be a number greater than 0, like 19.99.');
  const stock = parseWholeNumber(p.stock);
  if (stock === null) errors.push('Stock must be a whole number of 0 or more.');
  for (const link of p.images ? p.images.split('\n') : []) {
    if (!(/^https:\/\/\S+$/.test(link) || /^\/[\w\-./]+$/.test(link))) errors.push(`This photo link is not valid: ${link}`);
  }
  return { p, errors, values: { ...p, category_id: cat, price_cents: price, stock_n: stock } };
}

module.exports = { productFormHtml, readProduct };
