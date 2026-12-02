// "Lost your dashboard link?"
// GET  -> whether recovery by email is switched on
// POST -> emails a fresh private dashboard link to the address a creator signed up with
import { randomBytes } from 'node:crypto';
import { q } from './_lib/db.js';
import { handler, send, readBody, HttpError, sha256, ipHash } from './_lib/http.js';
import { getSettings } from './_lib/settings.js';
import { ensureSchema } from './_lib/schema.js';
import { canMailCreators, dashboardLink } from './_lib/mail.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default handler(async (req, res) => {
  await ensureSchema();
  const settings = await getSettings();
  const enabled = canMailCreators(settings);
  if (req.method === 'GET') return send(res, 200, { enabled });
  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
  if (!enabled) throw new HttpError(503, 'Email recovery is not set up yet. Email us and we will send you a new link.');

  const email = String((await readBody(req)).email ?? '').trim().toLowerCase().slice(0, 120);
  if (!EMAIL.test(email)) throw new HttpError(400, 'Enter the email address you signed up with.');

  const ip = ipHash(req), mailbox = sha256(`twotake-mail:${email}`).slice(0, 32);
  const [seen] = await q(
    `select count(*) filter (where ip_hash = $1)::int as by_ip, count(*) filter (where email_hash = $2)::int as by_email
     from mail_log where kind = 'recover' and ts > now() - interval '1 day'`,
    [ip, mailbox]
  );
  if (seen.by_ip >= 10) throw new HttpError(429, 'Too many requests from this network today. Try again tomorrow.');
  await q(`insert into mail_log (kind, email_hash, ip_hash) values ('recover', $1, $2)`, [mailbox, ip]);

  // At most three emails a day to one mailbox, so this cannot be used to flood someone.
  if (seen.by_email < 3) {
    const creators = await q(`select id, name, handle, email from creators where lower(email) = $1 order by id limit 5`, [email]);
    for (const c of creators) {
      // An extra key, not a replacement: links the creator already has keep working.
      const token = randomBytes(32).toString('base64url');
      await q(`insert into creator_tokens (token_hash, creator_id) values ($1, $2)`, [sha256(token), c.id]);
      await dashboardLink(settings, c, token);
    }
  }

  // The same answer whether or not the address is known, so nobody can use this to find out who is a creator.
  send(res, 200, { ok: true });
});
