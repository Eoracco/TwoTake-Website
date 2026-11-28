import { createHash, timingSafeEqual } from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export function query(req) {
  const fromUrl = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
  return { ...fromUrl, ...(req.query || {}) };
}

export async function readBody(req) {
  let b;
  try { b = req.body; } catch { throw new HttpError(400, 'Invalid JSON'); }
  if (b === undefined) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    b = Buffer.concat(chunks).toString('utf8');
  }
  if (Buffer.isBuffer(b)) b = b.toString('utf8');
  if (typeof b === 'string') {
    if (!b.trim()) return {};
    try { return JSON.parse(b); } catch { throw new HttpError(400, 'Invalid JSON'); }
  }
  return b || {};
}

export const sha256 = s => createHash('sha256').update(String(s)).digest('hex');

export function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

export function sameSecret(a, b) {
  if (!a || !b) return false;
  return timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
}

/** A hash of the caller's IP. We never store the IP itself. */
export function ipHash(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  return sha256(`twotake-partners:${ip}`).slice(0, 32);
}

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|slack|embedly|pinterest|curl|wget|python|node-fetch|axios|headless|lighthouse|monitor/i;
export const isBot = ua => !ua || BOT.test(ua);

export const cleanHandle = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);

/** Wraps a handler so thrown errors become JSON responses. */
export function handler(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(e);
      send(res, status, { error: status >= 500 && !e.status ? 'Something went wrong on our side.' : e.message });
    }
  };
}
