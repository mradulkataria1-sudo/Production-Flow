// Central error handling + tiny validation helpers (no extra dependencies).

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const badRequest = (msg, extra) => new HttpError(400, msg, extra);
const forbidden = (msg, extra) => new HttpError(403, msg, extra);
const notFound = (msg, extra) => new HttpError(404, msg, extra);
const conflict = (msg, extra) => new HttpError(409, msg, extra);

/**
 * Turns any thrown error into a safe JSON response.
 * Prisma internals and stack traces are never leaked to the client.
 */
function handleError(res, err) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, ...err.extra });
  }
  if (err && err.code === 'P2002') {
    const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : 'value';
    return res.status(409).json({ error: `A record with this ${target} already exists.` });
  }
  if (err && err.code === 'P2025') {
    return res.status(404).json({ error: 'Record not found.' });
  }
  if (err && err.code === 'P2003') {
    return res.status(409).json({ error: 'This record is referenced by other data and cannot be changed this way.' });
  }
  console.error('Unhandled error:', err);
  return res.status(500).json({ error: 'Internal server error.' });
}

// Wrap async route handlers so rejected promises always reach handleError.
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((err) => handleError(res, err));

// ---- validation helpers -------------------------------------------------
function requireString(value, field, { min = 1, max = 500 } = {}) {
  if (typeof value !== 'string' || value.trim().length < min) {
    throw badRequest(`${field} is required.`);
  }
  if (value.trim().length > max) throw badRequest(`${field} must be at most ${max} characters.`);
  return value.trim();
}

function optionalString(value, field, { max = 2000 } = {}) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw badRequest(`${field} must be text.`);
  if (value.trim().length > max) throw badRequest(`${field} must be at most ${max} characters.`);
  return value.trim();
}

function requireInt(value, field, { min = 1, max = 1_000_000 } = {}) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw badRequest(`${field} must be a whole number between ${min} and ${max}.`);
  }
  return n;
}

function requireEnum(value, allowed, field) {
  if (!allowed.includes(value)) {
    throw badRequest(`${field} must be one of: ${allowed.join(', ')}.`);
  }
  return value;
}

function requireDate(value, field) {
  const d = new Date(value);
  if (value === undefined || value === null || value === '' || Number.isNaN(d.getTime())) {
    throw badRequest(`${field} must be a valid date.`);
  }
  return d;
}

function requireEmail(value) {
  const email = requireString(value, 'Email', { max: 200 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Email is not valid.');
  return email;
}

function requirePassword(value) {
  if (typeof value !== 'string' || value.length < 8) {
    throw badRequest('Password must be at least 8 characters long.');
  }
  if (value.length > 100) throw badRequest('Password is too long.');
  return value;
}

module.exports = {
  HttpError,
  badRequest,
  forbidden,
  notFound,
  conflict,
  handleError,
  wrap,
  requireString,
  optionalString,
  requireInt,
  requireEnum,
  requireDate,
  requireEmail,
  requirePassword
};
