// App Store Server Notifications (version 2). Apple calls this when a
// subscription renews or a purchase is refunded, so earnings stay correct
// without the app being open.
import { q } from './_lib/db.js';
import { handler, send, readBody, HttpError } from './_lib/http.js';
import { getSettings, BUNDLE_ID } from './_lib/settings.js';
import { verifyAppleJWS } from './_lib/apple-jws.js';
import { recordTransaction, refundTransaction } from './_lib/ledger.js';
import { ensureSchema } from './_lib/schema.js';

export default handler(async (req, res) => {
  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
  await ensureSchema();
  const { signedPayload } = await readBody(req);
  const note = verifyAppleJWS(signedPayload);
  const data = note.data || {};
  if (data.bundleId !== BUNDLE_ID || !data.signedTransactionInfo) return send(res, 200, { ok: true, skipped: true });

  const tx = verifyAppleJWS(data.signedTransactionInfo);
  const original = String(tx.originalTransactionId || tx.transactionId);
  const [owner] = await q(`select creator_id from attributions where original_transaction_id = $1`, [original]);
  if (!owner) return send(res, 200, { ok: true, skipped: true }); // not a creator's customer

  if (note.notificationType === 'REFUND' || note.notificationType === 'REVOKE') {
    await refundTransaction(tx);
  } else {
    await recordTransaction(tx, owner.creator_id, await getSettings());
  }
  send(res, 200, { ok: true });
});
