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

/** Fixed-window, in-memory rate limit per client IP. */
export function rateLimit({ windowMs = 60_000, max = 40 } = {}) {
    const hits = new Map();
    setInterval(() => {
        const now = Date.now();
        for (const [ip, h] of hits) if (h.reset <= now) hits.delete(ip);
    }, windowMs).unref();

    return (req, res, next) => {
        const now = Date.now();
        let h = hits.get(req.ip);
        if (!h || h.reset <= now) {
            h = { count: 0, reset: now + windowMs };
            hits.set(req.ip, h);
        }
        if (++h.count > max) {
            res.set('Retry-After', String(Math.ceil((h.reset - now) / 1000)));
            return res.status(429).json({ error: 'Too many requests, slow down a little' });
        }
        next();
    };
}
