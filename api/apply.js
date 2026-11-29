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

const PLATFORM = { tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube' };

/**
 * Reduces whatever was typed or pasted to a plain username:
 * "@maya", "tiktok.com/@maya" and "https://www.tiktok.com/@maya?lang=en" all give "maya".
 * Returns '' when it does not look like a username.
 */
function username(platform, raw) {
  let s = clip(raw, 200).replace(/^https?:\/\//i, '').replace(/^(www|m)\./i, '');
  s = s.replace(/^(tiktok\.com|instagram\.com|youtube\.com)\//i, '');
  if (platform === 'youtube') {
    const id = s.match(/^channel\/([A-Za-z0-9_-]{10,40})/); // youtube.com/channel/UC… has no @name
    if (id) return `channel/${id[1]}`;
    s = s.replace(/^(c|user)\//i, '');
  }
  s = s.split(/[/?#]/)[0].replace(/^@/, '');
  return /^[A-Za-z0-9._-]{1,50}$/.test(s) ? s : '';
}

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

  const channels = {};
  for (const p of Object.keys(PLATFORM)) {
    if (!clip(b[p], 1)) continue;
    const name = username(p, b[p]);
    if (!name) throw new HttpError(400, `That ${PLATFORM[p]} name doesn't look right. Enter just your username.`);
    channels[p] = name;
  }
  const other = clip(b.other ?? b.channel, 200);
  if (other) channels.other = other;
  if (!Object.keys(channels).length) throw new HttpError(400, 'Add at least one place where you post.');
  const summary = Object.entries(channels).map(([p, v]) => (PLATFORM[p] ? `${PLATFORM[p]} @${v}` : v)).join(' · ').slice(0, 200);

  const ip = ipHash(req);
  const [{ n }] = await q(`select count(*)::int as n from creators where ip_hash = $1 and created_at > now() - interval '1 day'`, [ip]);
  if (n >= 5) throw new HttpError(429, 'Too many applications from this network today. Try again tomorrow.');

  const token = randomBytes(32).toString('base64url');
  const rows = await q(
    `insert into creators (handle, code, name, email, channel, channels, niche, paypal, token_hash, ip_hash)
     values ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10)
     on conflict do nothing returning id`,
    [handle, handle.toUpperCase(), name, email, summary, JSON.stringify(channels), clip(b.niche, 60), paypal, sha256(token), ip]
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
