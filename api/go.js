// twotake.vercel.app/@handle  ->  counts the click, then opens TwoTake on the App Store.
import { q } from './_lib/db.js';
import { query, ipHash, isBot, cleanHandle } from './_lib/http.js';
import { APP_ID } from './_lib/settings.js';
import { ensureSchema } from './_lib/schema.js';

const STORE = `https://apps.apple.com/app/apple-store/id${APP_ID}`;

export default async function go(req, res) {
  const handle = cleanHandle(query(req).h || decodeURIComponent(req.url.split('?')[0]).split('@')[1]);
  let dest = STORE;
  try {
    await ensureSchema();
    const rows = handle ? await q(`select id from creators where handle = $1`, [handle]) : [];
    if (rows[0]) {
      // Apple attributes the download to this campaign token. The provider token is required for that.
      const pt = process.env.APPLE_PROVIDER_TOKEN;
      dest = `${STORE}?${pt ? `pt=${encodeURIComponent(pt)}&` : ''}ct=${handle}&mt=8`;
      if (req.method === 'GET') {
        const ua = String(req.headers['user-agent'] || '').slice(0, 300);
        const ip = ipHash(req);
        // The same visitor clicking again within 10 minutes counts once.
        await q(
          `insert into clicks (creator_id, ip_hash, is_bot, ua)
           select $1, $2, $3, $4
           where not exists (
             select 1 from clicks where creator_id = $1 and ip_hash = $2 and ts > now() - interval '10 minutes'
           )`,
          [rows[0].id, ip, isBot(ua), ua]
        );
      }
    }
  } catch (e) {
    console.error(e); // never block the visitor on a logging problem
  }
  res.statusCode = 302;
  res.setHeader('Location', dest);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}
