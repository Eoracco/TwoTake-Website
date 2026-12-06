// twotake.vercel.app/@handle  ->  counts the click, then opens TwoTake on the App Store.
// twotake.vercel.app/get      ->  the QR code on the home page; opens the App Store under its own campaign name.
import { q } from './_lib/db.js';
import { query, ipHash, isBot, cleanHandle } from './_lib/http.js';
import { APP_ID } from './_lib/settings.js';
import { ensureSchema } from './_lib/schema.js';

const STORE = `https://apps.apple.com/app/apple-store/id${APP_ID}`;

/** The App Store page, tagged so Apple attributes the download to this campaign. The provider token is required for that. */
function campaign(name) {
  const pt = process.env.APPLE_PROVIDER_TOKEN;
  return `${STORE}?${pt ? `pt=${encodeURIComponent(pt)}&` : ''}ct=${name}&mt=8`;
}

export default async function go(req, res) {
  const handle = cleanHandle(query(req).h || decodeURIComponent(req.url.split('?')[0]).split('@')[1]);
  let dest = !handle && query(req).src === 'qr' ? campaign('website-qr') : STORE;
  try {
    await ensureSchema();
    const rows = handle ? await q(`select id from creators where handle = $1`, [handle]) : [];
    if (rows[0]) {
      dest = campaign(handle);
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
