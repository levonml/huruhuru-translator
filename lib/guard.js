import { timingSafeEqual } from 'crypto';

/**
 * Optional shared access code. If ACCESS_CODE is unset, everything is allowed
 * (fine on localhost; set it before putting the app online).
 */
export function accessGuard(code = process.env.ACCESS_CODE) {
    const expected = code ? Buffer.from(code) : null;
    return (req, res, next) => {
        if (!expected) return next();
        const given = Buffer.from(String(req.get('x-access-code') || ''));
        if (given.length === expected.length && timingSafeEqual(given, expected)) return next();
        res.status(401).json({ error: 'Access code required' });
    };
}

/** Fixed-window, in-memory counter: hit(key) → seconds to wait, or 0 if allowed. */
export function createLimiter({ windowMs = 60_000, max = 40 } = {}) {
    const hits = new Map();
    setInterval(() => {
        const now = Date.now();
        for (const [key, h] of hits) if (h.reset <= now) hits.delete(key);
    }, windowMs).unref();

    return function hit(key) {
        const now = Date.now();
        let h = hits.get(key);
        if (!h || h.reset <= now) {
            h = { count: 0, reset: now + windowMs };
            hits.set(key, h);
        }
        return ++h.count > max ? Math.ceil((h.reset - now) / 1000) : 0;
    };
}

/** Express middleware: rate limit per client IP. */
export function rateLimit(opts) {
    const hit = createLimiter(opts);
    return (req, res, next) => {
        const wait = hit(req.ip);
        if (!wait) return next();
        res.set('Retry-After', String(wait));
        res.status(429).json({ error: 'Too many requests, slow down a little' });
    };
}

/** Client IP for a raw (non-Express) request, honouring TRUST_PROXY like Express does for one hop. */
export function clientIp(req) {
    if (process.env.TRUST_PROXY) {
        const fwd = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
        if (fwd.length) return fwd.at(-1);
    }
    return req.socket.remoteAddress;
}
