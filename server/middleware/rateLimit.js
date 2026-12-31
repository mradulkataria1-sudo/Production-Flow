// Minimal in-memory rate limiter for brute-force protection on login.
// (For multi-instance deployments swap this for a shared store such as Redis.)

function createRateLimiter({ windowMs, max, keyFn, message }) {
  const hits = new Map();

  // Periodically drop expired entries so the map cannot grow without bound.
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
  }, windowMs);
  sweep.unref();

  return {
    // Counts a failed attempt for this request's key.
    recordFailure(req) {
      const key = keyFn(req);
      const now = Date.now();
      const entry = hits.get(key);
      if (!entry || entry.resetAt <= now) hits.set(key, { count: 1, resetAt: now + windowMs });
      else entry.count += 1;
    },
    // Clears the counter after a successful login.
    reset(req) {
      hits.delete(keyFn(req));
    },
    middleware(req, res, next) {
      const entry = hits.get(keyFn(req));
      if (entry && entry.resetAt > Date.now() && entry.count >= max) {
        const retryAfter = Math.ceil((entry.resetAt - Date.now()) / 1000);
        res.set('Retry-After', String(retryAfter));
        return res.status(429).json({ error: message || 'Too many attempts. Try again later.' });
      }
      next();
    }
  };
}

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyFn: (req) => `${req.ip}|${String(req.body?.email || '').toLowerCase()}`,
  message: 'Too many failed login attempts. Please wait 15 minutes and try again.'
});

module.exports = { createRateLimiter, loginLimiter };
