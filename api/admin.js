// The owner's view. Protected by ADMIN_PASSWORD (set it in Vercel's environment variables).
import { randomBytes } from 'node:crypto';
import { q } from './_lib/db.js';
import { handler, send, readBody, bearer, sameSecret, sha256, HttpError, cleanHandle } from './_lib/http.js';
import { ensureSchema } from './_lib/schema.js';
import { getSettings, saveSettings, commissionFor, SITE } from './_lib/settings.js';
import { markPaid, hasApprovedVideo, removeCreator } from './_lib/ledger.js';
import { syncDownloads, ascConfigured } from './_lib/asc.js';
import { mailKeySet, sendMail } from './_lib/mail.js';

async function overview() {
  const s = await getSettings();
  const partners = await q(
    `select c.handle, c.name, c.email, c.paypal, c.channel, c.channels, c.niche, c.status,
       to_char(c.created_at, 'YYYY-MM-DD') as joined,
       (select count(*) from clicks k where k.creator_id = c.id and not k.is_bot and k.day >= current_date - 29)::int as clicks,
       coalesce((select sum(d.count) from downloads_daily d where d.creator_id = c.id and d.day >= current_date - 29), 0)::int as downloads,
       (select count(distinct v.original_transaction_id) from conversions v
          where v.creator_id = c.id and v.environment = 'Production' and v.status in ('ok','trial','review','none')
            and v.purchased_at >= current_date - 29)::int as customers,
       coalesce((select sum(v.base_usd) from conversions v
          where v.creator_id = c.id and v.status = 'ok' and v.purchased_at >= current_date - 29), 0)::float8 as revenue,
       coalesce((select sum(v.commission_usd) from conversions v
          where v.creator_id = c.id and v.status = 'ok' and v.purchased_at >= current_date - 29), 0)::float8 as commission,
       coalesce((select sum(v.commission_usd) from conversions v
          where v.creator_id = c.id and v.status = 'ok' and v.payout_id is null
            and v.purchased_at + make_interval(days => $1::int) <= now()), 0)::float8 as due,
       (select count(*) from conversions v where v.creator_id = c.id and v.status = 'review')::int as needs_price,
       (select count(*) from videos x where x.creator_id = c.id and x.status = 'approved')::int as approved_videos,
       ((select count(*) from conversions v where v.creator_id = c.id and v.environment = 'Production')
          + (select count(*) from payouts o where o.creator_id = c.id))::int as records
     from creators c
     order by revenue desc, clicks desc, c.created_at desc`,
    [s.hold_days]
  );
  const videos = await q(
    `select v.id, v.url, v.platform, v.status, to_char(v.created_at, 'YYYY-MM-DD') as date, c.name, c.handle
     from videos v join creators c on c.id = v.creator_id
     order by (v.status = 'pending') desc, v.created_at desc, v.id desc limit 100`
  );
  const [log] = await q(`select to_char(ts, 'YYYY-MM-DD HH24:MI') as at, ok, detail from sync_log order by id desc limit 1`);
  const [tests] = await q(`select count(*)::int as n from conversions where environment <> 'Production'`);
  return {
    settings: s,
    partners,
    videos,
    last_sync: log || null,
    test_purchases: tests.n,
    setup: {
      provider_token: Boolean(process.env.APPLE_PROVIDER_TOKEN),
      app_store_connect_key: ascConfigured(),
      cron_secret: Boolean(process.env.CRON_SECRET),
      mail_key: mailKeySet(),
      prices: s.price_yearly != null && s.price_lifetime != null && s.price_monthly != null,
    },
    site: SITE,
  };
}

export default handler(async (req, res) => {
  if (!process.env.ADMIN_PASSWORD) throw new HttpError(503, 'Set ADMIN_PASSWORD in Vercel, then redeploy.');
  // The sign-in page sends a SHA-256 of what was typed, so the password can hold
  // any characters. Spaces around it are ignored on both sides: they are easy to
  // pick up when pasting into Vercel and impossible to see afterwards.
  const want = process.env.ADMIN_PASSWORD.normalize('NFC').trim();
  const given = bearer(req);
  const ok = given.startsWith('sha256:') ? sameSecret(given.slice(7), sha256(want)) : sameSecret(given, want);
  if (!ok) throw new HttpError(401, 'Wrong password.');
  await ensureSchema();

  if (req.method === 'GET') return send(res, 200, await overview());
  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');

  const b = await readBody(req);
  const s = await getSettings();
  const find = async () => {
    const [c] = await q(`select id, handle, status from creators where handle = $1`, [cleanHandle(b.handle)]);
    if (!c) throw new HttpError(404, 'No such partner.');
    return c;
  };
  let result = {};

  switch (b.action) {
    case 'approve':
    case 'resume': { const c = await find(); await q(`update creators set status = 'active' where id = $1`, [c.id]); break; }
    case 'pause': { const c = await find(); await q(`update creators set status = 'paused' where id = $1`, [c.id]); break; }
    case 'markPaid': {
      const c = await find();
      if (!(await hasApprovedVideo(c.id))) throw new HttpError(409, 'This partner has no approved video yet.');
      const amount = await markPaid(c.id, s.hold_days, String(b.note || '').slice(0, 200));
      if (!amount) throw new HttpError(409, 'Nothing has cleared for this partner yet.');
      result = { paid: amount };
      break;
    }
    case 'remove': {
      // For test sign-ups and applications the owner turns down. Anyone with a sale or a payout stays.
      const c = await find();
      if (!(await removeCreator(c.id))) throw new HttpError(409, 'This partner has sales or payouts. Pause them instead.');
      break;
    }
    case 'newLink': {
      // A fresh private dashboard link. The old one stops working.
      const c = await find();
      const token = randomBytes(32).toString('base64url');
      await q(`update creators set token_hash = $2 where id = $1`, [c.id, sha256(token)]);
      await q(`delete from creator_tokens where creator_id = $1`, [c.id]); // keys sent by email stop working too
      result = { dashboard: `https://${SITE}/partners/dashboard#${token}` };
      break;
    }
    case 'settings': {
      const next = await saveSettings(b.values);
      // Purchases that were waiting for a list price can be worked out now.
      for (const plan of ['yearly', 'lifetime', 'monthly']) {
        const price = next[`price_${plan}`];
        if (price == null) continue;
        await q(
          `update conversions set status = 'ok', base_usd = $2, commission_usd = $3 where status = 'review' and plan = $1`,
          [plan, price, commissionFor(next, plan, Number(price))]
        );
      }
      break;
    }
    case 'videoApprove':
    case 'videoReject': {
      const rows = await q(
        `update videos set status = $2, reviewed_at = now() where id = $1 returning id`,
        [Number(b.id) || 0, b.action === 'videoApprove' ? 'approved' : 'rejected']
      );
      if (!rows[0]) throw new HttpError(404, 'No such video.');
      break;
    }
    case 'sync': result = { sync: await syncDownloads() }; break;
    case 'testMail': {
      // Sends the owner a sample, so a wrong key or sender shows up here instead of at the first sign-up.
      if (!s.notify_email) throw new HttpError(400, 'Save the address for notices first.');
      result = { mail: await sendMail(s, { to: s.notify_email, subject: 'TwoTake Creators: test email', text: `This is a test from ${SITE}. New creators will be announced to this address.` }) };
      break;
    }
    default: throw new HttpError(400, 'Unknown action.');
  }
  send(res, 200, { ...result, ...(await overview()) });
});
