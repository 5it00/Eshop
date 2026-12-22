const { MIN_PASSWORD } = require('./config');

const str = (v) => (typeof v === 'string' ? v.trim() : '');

function isEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) && v.length <= 254;
}

function normalizePhone(v) {
  return str(v).replace(/[\s\-()]/g, '');
}

function isPhone(v) {
  return /^\+?[0-9]{7,15}$/.test(v);
}

function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) {
    return `Password must be at least ${MIN_PASSWORD} characters long.`;
  }
  if (pw.length > 200) return 'Password is too long.';
  return null;
}

// Parses a money amount typed by a person ("12", "12.5", "12.50") into cents.
function parseMoney(v) {
  const s = str(v);
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

function parseWholeNumber(v) {
  const s = str(v);
  if (!/^\d{1,9}$/.test(s)) return null;
  return Number(s);
}

function validateAddress(body) {
  const a = {
    city: str(body.city),
    area: str(body.area),
    street: str(body.street),
    building: str(body.building),
    notes: str(body.notes),
  };
  const missing = [];
  if (!a.city) missing.push('City');
  if (!a.area) missing.push('Area');
  if (!a.street) missing.push('Street');
  if (!a.building) missing.push('Building');
  const errors = [];
  if (missing.length) errors.push(`Please fill in: ${missing.join(', ')}.`);
  for (const k of ['city', 'area', 'street', 'building']) {
    if (a[k].length > 100) errors.push(`${k[0].toUpperCase() + k.slice(1)} is too long (max 100 characters).`);
  }
  if (a.notes.length > 300) errors.push('Notes are too long (max 300 characters).');
  return { address: a, errors, missing };
}

module.exports = { str, isEmail, normalizePhone, isPhone, passwordProblem, parseMoney, parseWholeNumber, validateAddress };
