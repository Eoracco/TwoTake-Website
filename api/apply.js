// GET  -> the program terms shown on the apply page
// POST -> a creator applies; returns their link, code and private dashboard link
import { randomBytes } from 'node:crypto';
import { q } from './_lib/db.js';
import { handler, send, readBody, HttpError, sha256, ipHash, cleanHandle } from './_lib/http.js';
import { getSettings, publicTerms, SITE } from './_lib/settings.js';
import { ensureSchema } from './_lib/schema.js';

const RESERVED = new Set(['admin', 'api', 'partners', 'twotake', 'apple', 'support', 'privacy', 'app']);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const clip = (s, n) => String(s ?? '').trim().slice(0, n);

export default handler(async (req, res) => {
  await ensureSchema();
  if (req.method === 'GET') return send(res, 200, publicTerms(await getSettings()));
  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');

  const b = await readBody(req);
  if (b.website) return send(res, 200, { ok: true }); // honeypot field: bots fill it, people never see it

  const name = clip(b.name, 80), email = clip(b.email, 120).toLowerCase(), handle = cleanHandle(b.handle);
  const paypal = clip(b.paypal, 120).toLowerCase() || email;
  if (!name) throw new HttpError(400, 'Enter your name.');
  if (!EMAIL.test(email)) throw new HttpError(400, 'Enter a valid email address.');
  if (handle.length < 3) throw new HttpError(400, 'Your handle needs at least 3 letters or numbers.');
  if (RESERVED.has(handle)) throw new HttpError(409, 'That handle is taken. Try another.');
  if (!EMAIL.test(paypal)) throw new HttpError(400, 'Enter a valid PayPal email.');

  const ip = ipHash(req);
  const [{ n }] = await q(`select count(*)::int as n from creators where ip_hash = $1 and created_at > now() - interval '1 day'`, [ip]);
  if (n >= 5) throw new HttpError(429, 'Too many applications from this network today. Try again tomorrow.');

  const token = randomBytes(32).toString('base64url');
  const rows = await q(
    `insert into creators (handle, code, name, email, channel, niche, paypal, token_hash, ip_hash)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     on conflict do nothing returning id`,
    [handle, handle.toUpperCase(), name, email, clip(b.channel, 200), clip(b.niche, 60), paypal, sha256(token), ip]
  );
  if (!rows[0]) throw new HttpError(409, 'That handle is taken. Try another.');

  send(res, 201, {
    ok: true,
    handle,
    code: handle.toUpperCase(),
    link: `${SITE}/@${handle}`,
    dashboard: `/partners/dashboard#${token}`,
  });
});
