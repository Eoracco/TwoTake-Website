// End-to-end check of the partner program against an in-memory database.
import assert from 'node:assert/strict';
import { start } from './dev.mjs';
import { parseDownloads } from '../api/_lib/asc.js';

const { server, db, signJWS, url } = await start(4199);
const j = async (path, init = {}) => {
  const res = await fetch(url + path, { redirect: 'manual', ...init, headers: { 'Content-Type': 'application/json', ...(init.headers || {}) } });
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body, headers: res.headers };
};
const admin = (body) => j('/api/admin', { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer dev-password' }, body: body && JSON.stringify(body) });
const ok = name => console.log('  ok  ' + name);
const NOW = Date.now(), DAY = 864e5;
let n = 1000;
const tx = (over = {}) => ({
  bundleId: 'com.eoracco.twotake', environment: 'Production', productId: 'com.eoracco.twotake.pro.yearly',
  transactionId: String(++n), originalTransactionId: String(n), purchaseDate: NOW, originalPurchaseDate: NOW,
  price: 29990, currency: 'USD', signedDate: NOW, ...over,
});

// --- a brand-new database: public pages must work before the owner ever signs in
assert.equal((await j('/api/apply')).status, 200);
assert.equal((await j('/@anyone', { headers: { 'User-Agent': 'Mozilla/5.0 Safari' } })).status, 302); ok('public pages create the tables on the first request');

// --- the QR code on the home page opens the App Store under its own campaign name
const qrGo = await j('/get'); assert.equal(qrGo.status, 302); assert.match(qrGo.headers.get('location'), /^https:\/\/apps\.apple\.com\/app\/apple-store\/id\d+\?(pt=[^&]+&)?ct=website-qr&mt=8$/);
assert.equal((await j('/api/go')).headers.get('location').includes('ct='), false); ok('the home page QR address redirects to the App Store as its own campaign');

// --- admin
assert.equal((await j('/api/admin')).status, 401); ok('admin needs the password');
let a = await admin(); assert.equal(a.status, 200); assert.deepEqual(a.body.partners, []); ok('admin signs in to an empty program');

// --- apply
let r = await j('/api/apply'); assert.equal(r.body.plans[0].pct, 40); assert.equal(r.body.plans[0].example, null); ok('public terms show percentages before prices are set');
r = await j('/api/apply', { method: 'POST', body: JSON.stringify({ name: 'Maya Lin', email: 'maya@example.com', handle: '@Maya.Films!',
  tiktok: '@maya.films', instagram: 'https://www.instagram.com/mayafilms/?hl=en', youtube: 'youtube.com/@MayaFilms', other: 'https://maya.example' }) });
assert.equal(r.status, 201); assert.equal(r.body.handle, 'mayafilms'); assert.equal(r.body.code, 'MAYAFILMS');
const token = r.body.dashboard.split('#')[1]; assert.ok(token.length > 30); ok('apply returns link, code and private dashboard link');
assert.deepEqual((await db.query(`select channels from creators where handle = 'mayafilms'`)).rows[0].channels,
  { tiktok: 'maya.films', instagram: 'mayafilms', youtube: 'MayaFilms', other: 'https://maya.example' }); ok('pasted links and @names are reduced to plain usernames per platform');
const apply = (body, ip) => j('/api/apply', { method: 'POST', body: JSON.stringify(body), headers: ip ? { 'X-Forwarded-For': ip } : {} });
r = await apply({ name: 'José Núñez', email: 'Jose@Example.com', instagram: 'jose.n' });
assert.equal(r.status, 201); assert.equal(r.body.handle, 'josenunez');
assert.deepEqual((await db.query(`select name, email, paypal, channels from creators where handle = 'josenunez'`)).rows[0],
  { name: 'José Núñez', email: 'jose@example.com', paypal: 'jose@example.com', channels: { instagram: 'jose.n' } }); ok('anyone can join with a real name, an email and one social account; the link comes from the name');
for (const name of [undefined, '', 'Maya', 'maya_films', 'maya@example.com', 'Maya 2', 'x y'])
  assert.equal((await apply({ name, email: 'n@example.com', handle: 'nameless', tiktok: 'nameless' })).status, 400, `name ${name}`);
assert.equal((await apply({ name: '王小明', email: 'wang@example.com', handle: 'xiaoming', tiktok: 'xiaoming' })).status, 201);
assert.equal((await apply({ name: "Anne-Marie O'Neil", email: 'am@example.com', youtube: 'annemarie' })).body.handle, 'annemarieoneil'); ok('a real name is required: first and last name, no usernames');
r = await apply({ name: 'Jose Nunez', email: 'jose2@example.com', tiktok: 'jose.two' }, '9.9.9.1');
assert.equal(r.status, 201); assert.equal(r.body.handle, 'josenunez2'); assert.equal(r.body.code, 'JOSENUNEZ2');
assert.equal((await apply({ name: '李雷', email: 'lilei@example.com', youtube: 'channel/UCabcdefghij1234567890AB', instagram: 'lei.li' }, '9.9.9.1')).body.handle, 'leili');
assert.equal((await apply({ name: 'Ad Min', email: 'adm@example.com', tiktok: 'adm' }, '9.9.9.1')).body.handle, 'admin2'); ok('nobody picks a link: a shared name gets a number, a non-Latin name uses the username, reserved words are skipped');
r = await apply({ name: 'No Socials', email: 'ns@example.com', handle: 'nosocials' });
assert.equal(r.status, 400); assert.match(r.body.error, /social account/); ok('at least one social account is required');
assert.equal((await apply({ name: 'Al Bo', email: 'x@example.com', handle: 'ab', tiktok: 'albo' })).status, 400);
assert.equal((await apply({ name: 'Bad Name', email: 'x@example.com', handle: 'badname', tiktok: 'not a name!!' })).status, 400); ok('a too-short link or a broken username is refused');
assert.equal((await apply({ name: 'Maya Two', email: 'x@example.com', handle: 'mayafilms', tiktok: 'x' })).status, 409); ok('a link that is already taken is refused');
assert.equal((await apply({ name: 'Some One', email: 'nope', handle: 'someone', tiktok: 'someone' })).status, 400); ok('bad email is refused');
await apply({ name: 'Diego Ruiz', email: 'd@example.com', handle: 'diego', youtube: 'https://youtube.com/channel/UCabcdefghij1234567890AB' });
assert.equal((await db.query(`select channels from creators where handle = 'diego'`)).rows[0].channels.youtube, 'channel/UCabcdefghij1234567890AB');

// --- clicks
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Safari/605';
r = await j('/@mayafilms', { headers: { 'User-Agent': UA, 'X-Forwarded-For': '1.1.1.1' } });
assert.equal(r.status, 302); assert.match(r.headers.get('location'), /id6802524670\?ct=mayafilms&mt=8$/); ok('link redirects to the App Store with the campaign token');
await j('/@mayafilms', { headers: { 'User-Agent': UA, 'X-Forwarded-For': '1.1.1.1' } });           // same visitor again
await j('/@mayafilms', { headers: { 'User-Agent': UA, 'X-Forwarded-For': '2.2.2.2' } });           // new visitor
await j('/@mayafilms', { headers: { 'User-Agent': 'facebookexternalhit/1.1', 'X-Forwarded-For': '3.3.3.3' } }); // link preview bot
r = await j('/@nobody', { headers: { 'User-Agent': UA } });
assert.equal(r.headers.get('location'), 'https://apps.apple.com/app/apple-store/id6802524670'); ok('unknown handle still opens the App Store');
const me = (days = 30) => j(`/api/me?days=${days}`, { headers: { Authorization: `Bearer ${token}` } });
r = await me(); assert.equal(r.status, 200); assert.equal(r.body.totals.clicks, 2); assert.equal(r.body.series.length, 30); ok('repeat clicks and bots are not counted');
assert.equal((await j('/api/me', { headers: { Authorization: 'Bearer wrong' } })).status, 401); ok('dashboard needs the private token');

// --- purchases
r = await j('/api/purchase?code=mayafilms'); assert.deepEqual(r.body, { valid: true, name: 'Maya Lin' });
r = await j('/api/purchase?code=zzz'); assert.equal(r.body.valid, false); ok('app can check a creator code');
const buy = (code, t) => j('/api/purchase', { method: 'POST', body: JSON.stringify({ code, jws: typeof t === 'string' ? t : signJWS(t) }) });

const yearly = tx();
r = await buy('MAYAFILMS', yearly); assert.equal(r.status, 200); assert.equal(r.body.status, 'ok');
r = await me(); assert.equal(r.body.totals.customers, 1); assert.equal(r.body.totals.earned, 10.2); assert.equal(r.body.balance.pending, 10.2); assert.equal(r.body.balance.ready, 0);
ok('yearly purchase: 40% of $29.99 after Apple\'s 15% = $10.20, held for 30 days');
r = await buy('MAYAFILMS', yearly); r = await me(); assert.equal(r.body.totals.earned, 10.2); ok('the same purchase sent twice counts once');
r = await buy('DIEGO', yearly); assert.equal(r.body.credited, false); ok('a second creator cannot claim the same purchase');

const good = signJWS(tx()), mid = good.length - 40; // change one character in the middle of the signature
const forged = good.slice(0, mid) + (good[mid] === 'A' ? 'B' : 'A') + good.slice(mid + 1);
assert.equal((await buy('MAYAFILMS', forged)).status, 422);
const swapped = signJWS(tx()).split('.'); swapped[1] = Buffer.from(JSON.stringify(tx({ price: 999990 }))).toString('base64url');
assert.equal((await buy('MAYAFILMS', swapped.join('.'))).status, 422); ok('forged or edited transactions are rejected');
const testRoot = globalThis.__TT_JWS_TEST__.rootFingerprint;
delete globalThis.__TT_JWS_TEST__.rootFingerprint; // now only Apple's real root is accepted
assert.equal((await buy('MAYAFILMS', tx())).status, 422); ok('a chain that does not end at Apple\'s root is rejected');
globalThis.__TT_JWS_TEST__.rootFingerprint = testRoot;

assert.equal((await buy('MAYAFILMS', tx({ bundleId: 'com.other.app' }))).status, 422);
assert.equal((await buy('MAYAFILMS', tx({ originalPurchaseDate: NOW - 10 * DAY, purchaseDate: NOW - 10 * DAY }))).status, 422); ok('other apps and old purchases are rejected');
r = await buy('MAYAFILMS', tx({ environment: 'Sandbox' })); assert.equal(r.body.status, 'test');
r = await buy('MAYAFILMS', tx({ productId: 'com.eoracco.twotake.pro.monthly', price: 0, offerDiscountType: 'FREE_TRIAL' })); assert.equal(r.body.status, 'trial');
r = await me(); assert.equal(r.body.totals.earned, 10.2); assert.equal(r.body.totals.customers, 2); ok('sandbox and free-trial purchases earn nothing yet');
r = await buy('MAYAFILMS', tx({ productId: 'com.eoracco.twotake.pro.lifetime', price: 1500000, currency: 'TWD' })); assert.equal(r.body.status, 'review'); ok('non-USD purchase waits for a list price');

// --- renewals and refunds via Apple's server notifications
const notify = (type, t) => j('/api/apple-notify', { method: 'POST', body: JSON.stringify({ signedPayload: signJWS({ notificationType: type, signedDate: NOW, data: { bundleId: 'com.eoracco.twotake', signedTransactionInfo: signJWS(t) } }) }) });
const monthly = tx({ productId: 'com.eoracco.twotake.pro.monthly', price: 4990 });
await buy('MAYAFILMS', monthly);
for (let i = 0; i < 13; i++) await notify('DID_RENEW', tx({ productId: 'com.eoracco.twotake.pro.monthly', price: 4990, originalTransactionId: monthly.originalTransactionId }));
let rows = (await db.query(`select status, count(*)::int n from conversions where original_transaction_id = $1 group by status`, [monthly.originalTransactionId])).rows;
assert.deepEqual(Object.fromEntries(rows.map(x => [x.status, x.n])), { ok: 12, none: 2 }); ok('monthly plan earns for 12 paid months, then stops');
assert.equal((await notify('DID_RENEW', tx())).body.skipped, true); ok('renewals from non-creator customers are ignored');
assert.equal((await j('/api/apple-notify', { method: 'POST', body: JSON.stringify({ signedPayload: 'a.b.c' }) })).status, 422); ok('unsigned notifications are rejected');

await notify('REFUND', yearly);
r = await me(); assert.equal(r.body.conversions.find(c => c.plan === 'yearly').status, 'refunded'); ok('refund before payout removes the earning');

// --- settings: list prices unlock the waiting purchase
a = await admin({ action: 'settings', values: { price_yearly: 29.99, price_lifetime: 49.99, price_monthly: 4.99, min_payout: 25, yearly_pct: 150, bogus: 1 } });
assert.equal(a.body.settings.yearly_pct, 100); assert.equal(a.body.settings.bogus, undefined);
a = await admin({ action: 'settings', values: { yearly_pct: 40 } });
rows = (await db.query(`select status, commission_usd::float8 c from conversions where plan = 'lifetime'`)).rows;
assert.deepEqual(rows, [{ status: 'ok', c: 10.62 }]); ok('setting list prices works out the waiting purchase ($49.99 lifetime at 25% = $10.62)');
r = await j('/api/apply'); assert.equal(r.body.plans.find(p => p.plan === 'yearly').example, 10.2); ok('apply page shows dollar examples once prices are set');

// --- payouts
a = await admin({ action: 'markPaid', handle: 'mayafilms' }); assert.equal(a.status, 409); ok('nothing can be paid inside the 30-day hold');
await db.query(`update conversions set purchased_at = purchased_at - interval '31 days'`);
a = await admin(); const maya = a.body.partners.find(p => p.handle === 'mayafilms');
assert.equal(maya.due.toFixed(2), '31.02'); ok(`after the hold, $${maya.due.toFixed(2)} is due (12 months at $1.70 plus $10.62)`);
// a payout also needs one approved video about TwoTake
assert.equal(maya.approved_videos, 0); assert.equal((await me()).body.payout_unlocked, false);
a = await admin({ action: 'markPaid', handle: 'mayafilms' }); assert.equal(a.status, 409); assert.match(a.body.error, /approved video/);
r = await j('/api/me', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ url: 'https://www.instagram.com/reel/Cx1AbCdEfGh/' }) }); assert.equal(r.status, 200);
assert.equal((await admin({ action: 'markPaid', handle: 'mayafilms' })).status, 409);
a = await admin({ action: 'videoApprove', id: (await admin()).body.videos[0].id });
assert.equal(a.body.partners.find(p => p.handle === 'mayafilms').approved_videos, 1); assert.equal((await me()).body.payout_unlocked, true);
ok('earnings are held until one of the creator\'s videos is approved');
a = await admin({ action: 'markPaid', handle: 'mayafilms', note: 'PayPal' }); assert.equal(a.body.paid, maya.due);
r = await me(90); assert.equal(r.body.balance.ready, 0); assert.equal(r.body.balance.paid, maya.due); assert.equal(r.body.payouts.length, 1); ok('mark paid moves the money to "paid" and empties "ready"');
assert.equal((await admin({ action: 'markPaid', handle: 'mayafilms' })).status, 409); ok('cannot pay the same earnings twice');

// refund after payout becomes a deduction from the next payout
const lifeId = (await db.query(`select transaction_id t from conversions where plan = 'lifetime'`)).rows[0].t;
await notify('REFUND', tx({ transactionId: lifeId, originalTransactionId: lifeId, productId: 'com.eoracco.twotake.pro.lifetime' }));
rows = (await db.query(`select commission_usd::float8 c from conversions where transaction_id = $1`, [lifeId + ':refund'])).rows;
assert.deepEqual(rows, [{ c: -10.62 }]); ok('refund after payout is deducted from the next payout');

// --- partner management
a = await admin({ action: 'approve', handle: 'diego' }); assert.equal(a.body.partners.find(p => p.handle === 'diego').status, 'active');
a = await admin({ action: 'pause', handle: 'diego' }); assert.equal((await j('/api/purchase?code=diego')).body.valid, false); ok('approve and pause work; a paused code stops earning');
// a sign-up that never earned anything can be deleted; one with sales or payouts cannot
await j('/@xiaoming', { headers: { 'User-Agent': 'Mozilla/5.0 Safari' } });
a = await admin(); assert.equal(a.body.partners.find(p => p.handle === 'xiaoming').records, 0); assert.ok(a.body.partners.find(p => p.handle === 'mayafilms').records > 0);
a = await admin({ action: 'remove', handle: 'xiaoming' }); assert.equal(a.status, 200); assert.ok(!a.body.partners.some(p => p.handle === 'xiaoming'));
assert.equal((await db.query(`select count(*)::int n from clicks k where not exists (select 1 from creators c where c.id = k.creator_id)`)).rows[0].n, 0);
assert.equal((await j('/api/purchase?code=xiaoming')).body.valid, false);
a = await admin({ action: 'remove', handle: 'mayafilms' }); assert.equal(a.status, 409); assert.match(a.body.error, /sales or payouts/);
assert.equal((await admin({ action: 'remove', handle: 'nobody-here' })).status, 404); ok('a test sign-up can be deleted with its clicks; a creator with sales or payouts cannot');
a = await admin({ action: 'newLink', handle: 'mayafilms' }); assert.match(a.body.dashboard, /dashboard#/);
assert.equal((await me()).status, 401); ok('a new dashboard link retires the old one');

// --- creators submit the videos they posted; the owner reviews them
const freshToken = a.body.dashboard.split('#')[1];
const mine = (body) => j('/api/me', { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${freshToken}` }, body: body && JSON.stringify(body) });
r = await mine({ url: 'https://www.tiktok.com/@maya.films/video/7301234567890123456?lang=en#share' });
assert.equal(r.status, 200); assert.deepEqual(r.body.videos.map(v => [v.platform, v.status]), [['tiktok', 'pending'], ['instagram', 'approved']]);
assert.equal((await mine({ url: 'https://www.tiktok.com/@maya.films/video/7301234567890123456?lang=en' })).status, 409);
assert.equal((await mine({ url: 'https://youtu.be/dQw4w9WgXcQ' })).body.videos[0].platform, 'youtube'); ok('a creator can add video links; the same link twice is refused');
for (const bad of ['http://www.tiktok.com/@x/video/1', 'https://evil.example/tiktok.com/video', 'https://faketiktok.com/@x/video/1', 'javascript:alert(1)', 'not a link', 'https://youtube.com'])
  assert.equal((await mine({ url: bad })).status, 400, bad);
ok('only https links to the known video sites are accepted');
a = await admin(); assert.equal(a.body.videos.length, 3); assert.equal(a.body.videos[0].name, 'Maya Lin');
a = await admin({ action: 'videoApprove', id: a.body.videos.find(v => v.platform === 'tiktok').id });
a = await admin({ action: 'videoReject', id: a.body.videos.find(v => v.platform === 'youtube').id });
assert.deepEqual((await mine()).body.videos.map(v => [v.platform, v.status]).sort(), [['instagram', 'approved'], ['tiktok', 'approved'], ['youtube', 'rejected']]);
assert.equal((await admin({ action: 'videoApprove', id: 99999 })).status, 404); ok('the owner approves or declines each video and the creator sees the result');

// --- email through Resend (captured here instead of sent)
const mailbox = globalThis.__TT_MAIL__ = [];
const asCreator = t => j('/api/me', { headers: { Authorization: `Bearer ${t}` } });
const recover = (email, ip = '8.8.8.1') => j('/api/recover', { method: 'POST', body: JSON.stringify({ email }), headers: { 'X-Forwarded-For': ip } });
r = await apply({ name: 'Quiet Start', email: 'quiet@example.com', tiktok: 'quiet' }, '7.7.7.1');
assert.equal(r.body.emailed, false); assert.equal(mailbox.length, 0); ok('without a Resend key nothing is sent and sign-up still works');
process.env.RESEND_API_KEY = 'test-key';
assert.equal((await j('/api/recover')).body.enabled, false);
assert.equal((await recover('maya@example.com')).status, 503);
a = await admin({ action: 'settings', values: { notify_email: ' owner@example.com ' } }); assert.equal(a.body.settings.notify_email, 'owner@example.com'); assert.equal(a.body.setup.mail_key, true);
r = await apply({ name: 'Nora Kim', email: 'nora@example.com', instagram: 'norakim' }, '7.7.7.1');
assert.equal(r.body.emailed, false); assert.equal(mailbox.length, 1);
assert.deepEqual(mailbox[0].to, ['owner@example.com']); assert.match(mailbox[0].from, /onboarding@resend\.dev/); assert.equal(mailbox[0].reply_to, 'nora@example.com');
assert.match(mailbox[0].subject, /Nora Kim \(@norakim\)/); assert.match(mailbox[0].text, /instagram\.com\/norakim/); assert.ok(!mailbox[0].text.includes('dashboard#'));
assert.match(mailbox[0].html, /Nora Kim just joined\./); assert.match(mailbox[0].html, /href="https:\/\/www\.instagram\.com\/norakim"/); assert.ok(!mailbox[0].html.includes('dashboard#')); assert.ok(!mailbox[0].html.includes('<script'));
ok('with only a Resend key, the owner is told about each new creator and the creator is not emailed');
a = await admin({ action: 'testMail' }); assert.equal(a.body.mail.ok, true); assert.equal(mailbox.length, 2); ok('the owner can send a test email from the admin page');

await admin({ action: 'settings', values: { mail_from: 'creators@akuso.example' } });
r = await apply({ name: 'Omar Haddad', email: 'omar@example.com', tiktok: 'omar' }, '7.7.7.1');
assert.equal(r.body.emailed, true);
const toOmar = mailbox.find(m => m.to[0] === 'omar@example.com');
assert.equal(toOmar.from, 'TwoTake Creators <creators@akuso.example>'); assert.equal(toOmar.reply_to, 'owner@example.com');
assert.ok(toOmar.text.includes(r.body.dashboard)); assert.ok(toOmar.text.includes('OMARHADDAD'));
ok('with a sender on a verified domain, a new creator is emailed their link, code and dashboard');

assert.equal((await j('/api/recover')).body.enabled, true);
let count = mailbox.length;
assert.equal((await recover('nobody@example.com')).status, 200); assert.equal(mailbox.length, count);
assert.equal((await recover(' Omar@Example.com ')).status, 200); assert.equal(mailbox.length, count + 1);
const emailedKey = mailbox.at(-1).text.match(/dashboard#([A-Za-z0-9_-]+)/)[1];
assert.equal((await asCreator(emailedKey)).body.creator.code, 'OMARHADDAD');
assert.equal((await asCreator(r.body.dashboard.split('#')[1])).status, 200);
ok('a lost dashboard link can be emailed again; the first link keeps working, and unknown addresses get the same answer');
await recover('omar@example.com'); await recover('omar@example.com'); count = mailbox.length;
await recover('omar@example.com'); assert.equal(mailbox.length, count);
assert.equal((await recover('not an email')).status, 400); ok('one mailbox gets at most three recovery emails a day');
await admin({ action: 'newLink', handle: 'omarhaddad' });
assert.equal((await asCreator(emailedKey)).status, 401); assert.equal((await asCreator(r.body.dashboard.split('#')[1])).status, 401);
ok('a new link from the owner retires every earlier key, emailed ones included');
delete globalThis.__TT_MAIL__; delete process.env.RESEND_API_KEY;
await admin({ action: 'settings', values: { notify_email: '', mail_from: '' } });

// --- admin sign-in the way the page does it: hashed, any characters, stray spaces ignored
const { createHash } = await import('node:crypto');
const asPage = text => 'sha256:' + createHash('sha256').update(text.normalize('NFC').trim()).digest('hex');
const signIn = auth => j('/api/admin', { headers: { Authorization: `Bearer ${auth}` } });
process.env.ADMIN_PASSWORD = '  Twotake 密码 2026 \n';
assert.equal((await signIn(asPage('Twotake 密码 2026'))).status, 200);
assert.equal((await signIn(asPage('twotake 密码 2026'))).status, 401);
process.env.ADMIN_PASSWORD = 'dev-password'; ok('admin password may contain any characters; spaces around it are ignored');

// --- Apple downloads report parsing
const tsv = 'Date\tApp Name\tDownload Type\tCampaign\tCounts\n2026-11-20\tTwoTake\tFirst-time download\tMayaFilms\t7\n2026-11-20\tTwoTake\tRedownload\tMayaFilms\t3\n2026-11-20\tTwoTake\tFirst-time download\t\t40\n2026-11-20\tTwoTake\tFirst-time download\tmayafilms\t2\n';
assert.deepEqual(parseDownloads(tsv), { '2026-11-20|mayafilms': 9 }); ok('downloads report: first-time downloads summed per campaign');
assert.equal((await j('/api/cron-apple')).status, 401);
r = await j('/api/cron-apple', { headers: { Authorization: 'Bearer dev-cron' } }); assert.equal(r.body.ok, false); ok('daily sync is locked and reports a missing Apple key');

console.log('\nAll checks passed.');
server.close();
process.exit(0);
