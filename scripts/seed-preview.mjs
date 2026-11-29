// Fills the local preview with example partners so the pages can be looked at. Never runs in production.
import { start } from './dev.mjs';
const { db, signJWS, url } = await start(4173);
const url0 = url;
const post = (p, body, headers = {}) => fetch(url + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }).then(r => r.json());
const adm = body => post('/api/admin', body, { Authorization: 'Bearer dev-password' });
await fetch(url + '/api/admin', { headers: { Authorization: 'Bearer dev-password' } });
await adm({ action: 'settings', values: { price_yearly: 29.99, price_lifetime: 49.99, price_monthly: 4.99 } });
const people = [['Maya Lin', 'mayafilms', { youtube: 'mayafilms', tiktok: 'maya.films', instagram: 'mayafilms' }], ['Diego Ruiz', 'diegoshoots', { tiktok: 'diegoshoots' }], ['Priya Nair', 'priyafit', { instagram: 'priyafit', youtube: 'priyafit' }], ['Ken Ito', 'kenitovlog', { youtube: 'kenito', other: 'https://kenito.example' }]];
const tokens = {};
for (const [name, handle, where] of people) tokens[handle] = (await post('/api/apply', { name, email: `${handle}@example.com`, handle, ...where }, { 'X-Forwarded-For': handle })).dashboard;
for (const h of ['mayafilms', 'diegoshoots', 'priyafit']) await adm({ action: 'approve', handle: h });
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const ids = Object.fromEntries((await db.query('select id, handle from creators')).rows.map(r => [r.handle, r.id]));
for (const [h, scale] of [['mayafilms', 1], ['diegoshoots', 1.7], ['priyafit', 0.6]]) {
  for (let d = 0; d < 90; d++) {
    const spike = [6, 7, 29, 30].includes(d) ? 3 : 1, n = Math.round((6 + rnd() * 10) * scale * spike);
    await db.query(`insert into clicks (creator_id, ts, day, ip_hash, is_bot) select $1, now() - make_interval(days => $2), current_date - $2::int, 'x', false from generate_series(1, $3)`, [ids[h], d, n]);
    if (d >= 2) await db.query(`insert into downloads_daily values ($1, current_date - $2::int, $3)`, [ids[h], d, Math.round(n * (0.15 + rnd() * 0.1))]);
  }
}
let t = 5000; const NOW = Date.now(), DAY = 864e5;
const plans = [['yearly', 29990], ['yearly', 29990], ['monthly', 4990], ['lifetime', 49990], ['yearly', 29990], ['monthly', 4990], ['yearly', 29990], ['lifetime', 49990]];
for (const [h, count] of [['mayafilms', 8], ['diegoshoots', 8], ['priyafit', 3]]) {
  for (let i = 0; i < count; i++) {
    const [plan, price] = plans[i], age = Math.round(1 + i * 9 + rnd() * 3);
    const tx = { bundleId: 'com.eoracco.twotake', environment: 'Production', productId: `com.eoracco.twotake.pro.${plan}`, transactionId: String(++t), originalTransactionId: String(t), purchaseDate: NOW, originalPurchaseDate: NOW, price, currency: 'USD', signedDate: NOW };
    await post('/api/purchase', { code: h, jws: signJWS(tx) });
    await db.query(`update conversions set purchased_at = now() - make_interval(days => $2) where transaction_id = $1`, [String(t), age]);
  }
}
for (const [h, url] of [['mayafilms', 'https://www.tiktok.com/@maya.films/video/7301234567890123456'], ['mayafilms', 'https://www.youtube.com/shorts/aB3dEfGhIjK'], ['diegoshoots', 'https://www.instagram.com/reel/C9xYzAbCdEf/']])
  await fetch(url0 + '/api/me', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokens[h].split('#')[1] }, body: JSON.stringify({ url }) });
await adm({ action: 'videoApprove', id: 1 });
await db.query(`insert into payouts (creator_id, amount_usd, paid_at) values ($1, 20.82, now() - interval '27 days')`, [ids.mayafilms]);
await db.query(`update conversions set payout_id = (select max(id) from payouts) where creator_id = $1 and purchased_at < now() - interval '58 days'`, [ids.mayafilms]);
console.log(`Preview ready: ${url}/partners`);
console.log(`Maya's dashboard: ${url}${tokens.mayafilms}`);
console.log('TOKEN ' + tokens.mayafilms.split('#')[1]);
