// The product form and its checks, shared by the admin panel (KAN-30) and the
// seller dashboard (KAN-38), so both follow exactly the same rules.
// Photos (KAN-49): current photos can be removed, links can be added, and up to
// 5 image files can be uploaded at once.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db } = require('./db');
const { h, centsToInput, csrfField, errorsBox } = require('./views');
const { str, parseMoney, parseWholeNumber } = require('./validate');
const { UPLOAD_DIR, MAX_UPLOAD_BYTES, MAX_UPLOAD_FILES } = require('./config');

const imageList = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
const isSafeImageLink = (link) => /^https:\/\/\S+$/.test(link) || /^\/[\w\-./]+$/.test(link);

// Works out the image type from the file's first bytes, not from its name.
function sniffImage(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 6 && /^GIF8[79]a$/.test(buf.slice(0, 6).toString('latin1'))) return 'gif';
  if (buf.length >= 12 && buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

function productFormHtml(ctx, { p = {}, errors = [], action, cancelHref, title }) {
  const cats = db.prepare('SELECT * FROM categories ORDER BY name').all();
  const current = imageList(p.images);
  return `
<h1>${h(title)}</h1>
${errorsBox(errors)}
${cats.length ? '' : '<div class="alert alert-info">There are no categories yet. The store admin needs to create one first.</div>'}
<form method="post" action="${h(action)}" class="card form" enctype="multipart/form-data" novalidate>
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
  <fieldset class="photos">
    <legend>Photos</legend>
    ${current.length ? `<p class="hint">The first photo is the main picture. Tick a photo to remove it.</p>
    <ul class="photo-list plain">
      ${current.map((src, i) => `<li><input type="hidden" name="keep_image" value="${h(src)}">
        <img src="${h(src)}" alt="Photo ${i + 1}" width="120" height="83">
        <label class="check"><input type="checkbox" name="remove_image" value="${h(src)}"> Remove</label></li>`).join('')}
    </ul>` : '<p class="hint">No photos yet. Products without a photo show a placeholder picture.</p>'}
    <label>Upload photos <input type="file" name="photos" accept="image/jpeg,image/png,image/webp,image/gif" multiple data-testid="photo-upload"></label>
    <p class="hint">Up to ${MAX_UPLOAD_FILES} photos at once: JPG, PNG, WEBP or GIF, up to ${MAX_UPLOAD_BYTES / 1024 / 1024} MB each.</p>
    <label>Or add photo links (one per line) <textarea name="image_links" rows="2" placeholder="https://example.com/photo.jpg">${h(p.image_links)}</textarea></label>
  </fieldset>
  <label class="check"><input type="checkbox" name="hidden" value="1" ${Number(p.hidden) ? 'checked' : ''}> Hidden from the store</label>
  <button type="submit" class="btn">Save product</button> <a href="${h(cancelHref)}">Cancel</a>
</form>`;
}

// Reads and checks the form. Nothing is written to disk here: call
// saveUploads(result) only after every check has passed.
function readProduct(ctx) {
  const form = ctx.form || new URLSearchParams();
  const body = ctx.body || {};
  const removed = new Set(form.getAll('remove_image'));
  const kept = form.getAll('keep_image').map((s) => s.trim()).filter((s) => s && !removed.has(s));
  const links = imageList(str(body.image_links).replace(/\r/g, ''));
  const p = {
    name: str(body.name),
    category_id: str(body.category_id),
    price: str(body.price),
    stock: str(body.stock),
    description: str(body.description),
    images: kept.join('\n'),
    image_links: links.join('\n'),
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
  for (const link of [...kept, ...links]) {
    if (!isSafeImageLink(link)) errors.push(`This photo link is not valid: ${link}`);
  }
  const uploads = [];
  const files = (ctx.files || []).filter((f) => f.field === 'photos' && (f.filename || f.data.length));
  if (files.length > MAX_UPLOAD_FILES) errors.push(`You can upload up to ${MAX_UPLOAD_FILES} photos at once.`);
  for (const f of files.slice(0, MAX_UPLOAD_FILES)) {
    const type = sniffImage(f.data);
    if (f.data.length > MAX_UPLOAD_BYTES) errors.push(`"${f.filename}" is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`);
    else if (!type) errors.push(`"${f.filename}" is not a JPG, PNG, WEBP or GIF image.`);
    else uploads.push({ type, data: f.data });
  }
  if (errors.length && files.length) errors.push('Please choose your photo files again.');
  return { p, errors, uploads, values: { ...p, category_id: cat, price_cents: price, stock_n: stock } };
}

// Saves uploaded photos with random names and returns the product's final photo list.
function saveUploads(result) {
  const saved = [];
  if (result.uploads.length) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  for (const u of result.uploads) {
    const name = `${crypto.randomBytes(16).toString('hex')}.${u.type}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, name), u.data);
    saved.push(`/uploads/${name}`);
  }
  return [...imageList(result.p.images), ...imageList(result.p.image_links), ...saved].join('\n');
}

module.exports = { productFormHtml, readProduct, saveUploads, sniffImage };
