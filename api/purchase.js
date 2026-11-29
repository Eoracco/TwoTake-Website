// Called by the TwoTake app.
// GET  ?code=MAYA      -> is this a real creator code? (so the app can confirm it before purchase)
// POST {code, jws}     -> the customer bought Pro after entering a creator code.
//                         jws is the transaction exactly as Apple signed it.
import { q } from './_lib/db.js';
import { handler, send, query, readBody, HttpError, cleanHandle } from './_lib/http.js';
import { getSettings, BUNDLE_ID, PRODUCTS } from './_lib/settings.js';
import { verifyAppleJWS } from './_lib/apple-jws.js';
import { recordTransaction } from './_lib/ledger.js';
import { ensureSchema } from './_lib/schema.js';

const WINDOW_MS = 72 * 3600 * 1000; // a code only counts for a purchase made in the last 3 days

async function creatorFor(code) {
  const handle = cleanHandle(code);
  if (handle.length < 3) return null;
  const [c] = await q(`select id, name from creators where handle = $1 and status in ('active','pending')`, [handle]);
  return c || null;
}

export default handler(async (req, res) => {
  await ensureSchema();
  if (req.method === 'GET') {
    const c = await creatorFor(query(req).code);
    return send(res, 200, c ? { valid: true, name: c.name } : { valid: false });
  }
  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');

  const b = await readBody(req);
  const creator = await creatorFor(b.code);
  if (!creator) throw new HttpError(404, 'That creator code does not exist.');

  const tx = verifyAppleJWS(b.jws);
  if (tx.bundleId !== BUNDLE_ID) throw new HttpError(422, 'This purchase is not for TwoTake.');
  if (!PRODUCTS[tx.productId]) throw new HttpError(422, 'This product does not earn commission.');
  const original = String(tx.originalTransactionId || tx.transactionId);
  const firstBought = Number(tx.originalPurchaseDate || tx.purchaseDate) || 0;
  if (Date.now() - firstBought > WINDOW_MS) throw new HttpError(422, 'Creator codes only apply to new purchases.');

  // The first code entered for a purchase keeps it.
  await q(
    `insert into attributions (original_transaction_id, creator_id) values ($1, $2)
     on conflict (original_transaction_id) do nothing`,
    [original, creator.id]
  );
  const [owner] = await q(`select creator_id from attributions where original_transaction_id = $1`, [original]);
  const status = await recordTransaction(tx, owner.creator_id, await getSettings());
  send(res, 200, { ok: true, credited: owner.creator_id === creator.id, status });
});
