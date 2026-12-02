// GET  -> the program terms shown on the apply page
// POST -> a creator applies; returns their link, code and private dashboard link
import { randomBytes, randomInt } from 'node:crypto';
import { q } from './_lib/db.js';
import { handler, send, readBody, HttpError, sha256, ipHash, cleanHandle } from './_lib/http.js';
import { getSettings, publicTerms, SITE } from './_lib/settings.js';
import { ensureSchema } from './_lib/schema.js';
import { ownerNotice, welcome, canMailCreators } from './_lib/mail.js';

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

/** Accents off, so "José Núñez" can become the link "josenunez". */
const plain = s => String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '');

/**
 * A person's own name: letters only, and a first and last name when it is written in Latin letters
 * (names in scripts such as Chinese or Korean are usually written without a space).
 * Returns '' for anything else: usernames, emails, single words, numbers.
 */
function realName(raw) {
  const s = clip(raw, 80).replace(/\s+/g, ' ');
  if (!/^[\p{L}\p{M}][\p{L}\p{M}'’.\- ]*$/u.test(s)) return '';
  const letters = s.replace(/[^\p{L}]/gu, '').length;
  if (/^[\p{Script=Latin}\p{M}'’.\- ]+$/u.test(s)) {
    return s.split(' ').filter(w => /\p{L}/u.test(w)).length >= 2 && letters >= 3 ? s : '';
  }
  return letters >= 2 ? s : '';
}

export default handler(async (req, res) => {
  await ensureSchema();
  const settings = await getSettings();
  if (req.method === 'GET') return send(res, 200, publicTerms(settings));
  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');

  const b = await readBody(req);
  if (b.website) return send(res, 200, { ok: true }); // honeypot field: bots fill it, people never see it

  // Anyone can join, but we need to know who we are paying: a real name, an email and at least one social account.
  const email = clip(b.email, 120).toLowerCase();
  const name = realName(b.name);
  if (!name) throw new HttpError(400, 'Enter your real first and last name.');
  if (!EMAIL.test(email)) throw new HttpError(400, 'Enter a valid email address.');
  const paypal = clip(b.paypal, 120).toLowerCase() || email;
  if (!EMAIL.test(paypal)) throw new HttpError(400, 'Enter a valid PayPal email.');

  const channels = {};
  for (const p of Object.keys(PLATFORM)) {
    if (!clip(b[p], 1)) continue;
    const user = username(p, b[p]);
    if (!user) throw new HttpError(400, `That ${PLATFORM[p]} name doesn't look right. Enter just your username.`);
    channels[p] = user;
  }
  const other = clip(b.other ?? b.channel, 200);
  if (other) channels.other = other;
  if (!Object.keys(channels).length) throw new HttpError(400, 'Add at least one social account: TikTok, Instagram or YouTube.');
  const summary = Object.entries(channels).map(([p, v]) => (PLATFORM[p] ? `${PLATFORM[p]} @${v}` : v)).join(' · ').slice(0, 200);

  // Nobody picks a link: it is made from the name. When two people share a name the later one
  // gets a number (mayalin, mayalin2, ...). A name with no Latin letters falls back to a username.
  // A link sent with the request (the API, or an older copy of the page) is used as given.
  const asked = cleanHandle(b.handle);
  let candidates = [asked];
  if (asked) {
    if (asked.length < 3) throw new HttpError(400, 'Your link needs at least 3 letters or numbers.');
  } else {
    let base = cleanHandle(plain(name));
    if (base.length < 3) base = Object.keys(PLATFORM).map(p => cleanHandle(channels[p])).find(v => v.length >= 3 && !v.startsWith('channel')) || 'creator';
    base = base.slice(0, 20);
    candidates = [base, ...[2, 3, 4, 5, 6, 7, 8, 9].map(n => base + n), ...[0, 0, 0, 0].map(() => base + randomInt(100, 1000))];
  }
  candidates = candidates.filter(h => !RESERVED.has(h));

  const ip = ipHash(req);
  const [{ n }] = await q(`select count(*)::int as n from creators where ip_hash = $1 and created_at > now() - interval '1 day'`, [ip]);
  if (n >= 5) throw new HttpError(429, 'Too many applications from this network today. Try again tomorrow.');

  const token = randomBytes(32).toString('base64url');
  let handle;
  for (const candidate of candidates) {
    const rows = await q(
      `insert into creators (handle, code, name, email, channel, channels, niche, paypal, token_hash, ip_hash)
       values ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10)
       on conflict do nothing returning id`,
      [candidate, candidate.toUpperCase(), name, email, summary, JSON.stringify(channels), clip(b.niche, 60), paypal, sha256(token), ip]
    );
    if (rows[0]) { handle = candidate; break; }
  }
  if (!handle) throw new HttpError(409, 'That link is taken. Try another.');

  // Mail is a courtesy on top of the sign-up: whatever happens to it, the creator is in.
  const joined = { name, email, handle, channels };
  const [, sent] = await Promise.all([
    settings.notify_email ? ownerNotice(settings, joined) : null,
    canMailCreators(settings) ? welcome(settings, joined, token) : null,
  ]);

  send(res, 201, {
    ok: true,
    handle,
    code: handle.toUpperCase(),
    link: `${SITE}/@${handle}`,
    dashboard: `/partners/dashboard#${token}`,
    emailed: Boolean(sent?.ok),
  });
});
