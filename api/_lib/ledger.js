// Turns verified Apple transactions into creator earnings.
import { q } from './db.js';
import { PRODUCTS, commissionFor } from './settings.js';

/**
 * Records one Apple transaction for a creator. Safe to call more than once for
 * the same transaction. Returns the stored status.
 *
 * Status values:
 *   ok       earns commission
 *   trial    free trial; the creator earns when the customer's first payment arrives
 *   none     a paid renewal past the commission window
 *   review   no USD price to work from; set list prices in Settings
 *   test     sandbox / TestFlight purchase
 *   refunded Apple refunded the customer
 */
export async function recordTransaction(tx, creatorId, settings) {
  const plan = PRODUCTS[tx.productId];
  if (!plan) return 'ignored';

  const existing = await q(`select status from conversions where transaction_id = $1`, [String(tx.transactionId)]);
  if (existing[0]) return existing[0].status;

  const original = String(tx.originalTransactionId || tx.transactionId);
  const priceMilli = Number.isFinite(Number(tx.price)) ? Number(tx.price) : null;
  const trial = tx.offerDiscountType === 'FREE_TRIAL' || priceMilli === 0;
  const listPrice = settings[`price_${plan}`];
  const base = listPrice != null ? Number(listPrice)
    : (tx.currency === 'USD' && priceMilli != null ? priceMilli / 1000 : null);

  let status = 'ok';
  if (tx.revocationDate) status = 'refunded';
  else if (tx.environment !== 'Production') status = 'test';
  else if (trial) status = 'trial';
  else {
    const limit = plan === 'monthly' ? settings.monthly_months : 1;
    const paid = await q(
      `select count(*)::int as n from conversions
       where original_transaction_id = $1 and status in ('ok','review') and transaction_id not like '%:refund'`,
      [original]
    );
    if (paid[0].n >= limit) status = 'none';
    else if (base == null) status = 'review';
  }

  const commission = status === 'ok' ? commissionFor(settings, plan, base) : 0;
  await q(
    `insert into conversions
       (creator_id, transaction_id, original_transaction_id, product_id, plan, purchased_at,
        price_milli, currency, base_usd, commission_usd, environment, status)
     values ($1,$2,$3,$4,$5,to_timestamp($6::double precision / 1000),$7,$8,$9,$10,$11,$12)
     on conflict (transaction_id) do nothing`,
    [creatorId, String(tx.transactionId), original, tx.productId, plan,
     Number(tx.purchaseDate) || Date.now(), priceMilli, tx.currency || null,
     status === 'ok' ? base : 0, commission, tx.environment || 'Production', status]
  );
  return status;
}

/** Apple refunded or revoked a purchase. Unpaid earnings vanish; paid ones are clawed back. */
export async function refundTransaction(tx) {
  const rows = await q(
    `select id, creator_id, commission_usd::float8 as commission, payout_id, original_transaction_id,
            product_id, plan, purchased_at, status
     from conversions where transaction_id = $1`,
    [String(tx.transactionId)]
  );
  const c = rows[0];
  if (!c || c.status === 'refunded') return false;
  await q(`update conversions set status = 'refunded' where id = $1`, [c.id]);
  if (c.payout_id && c.commission > 0) {
    await q(
      `insert into conversions
         (creator_id, transaction_id, original_transaction_id, product_id, plan, purchased_at,
          base_usd, commission_usd, status)
       values ($1,$2,$3,$4,$5,$6,0,$7,'ok')
       on conflict (transaction_id) do nothing`,
      [c.creator_id, `${tx.transactionId}:refund`, c.original_transaction_id, c.product_id, c.plan,
       c.purchased_at, -c.commission]
    );
  }
  return true;
}

/** Money a creator has earned: ready to pay, still inside the refund window, and already paid. */
export async function balances(creatorId, holdDays) {
  const [b] = await q(
    `select
       coalesce(sum(commission_usd) filter (where purchased_at + make_interval(days => $2::int) <= now()), 0)::float8 as ready,
       coalesce(sum(commission_usd) filter (where purchased_at + make_interval(days => $2::int) >  now()), 0)::float8 as pending
     from conversions where creator_id = $1 and status = 'ok' and payout_id is null`,
    [creatorId, holdDays]
  );
  const [p] = await q(`select coalesce(sum(amount_usd), 0)::float8 as paid from payouts where creator_id = $1`, [creatorId]);
  return { ready: Math.max(0, b.ready), pending: b.pending, paid: p.paid };
}

/** A payout waits until the owner has approved at least one of the creator's videos about TwoTake. */
export async function hasApprovedVideo(creatorId) {
  const [r] = await q(`select count(*)::int as n from videos where creator_id = $1 and status = 'approved'`, [creatorId]);
  return r.n > 0;
}

/**
 * Deletes a creator who never earned anything: a test sign-up, or an application the owner turns down.
 * Refuses once there is a real sale or a payout, because those records have to stay. Returns whether it deleted.
 */
export async function removeCreator(creatorId) {
  const [m] = await q(
    `select (select count(*) from conversions where creator_id = $1 and environment = 'Production')::int as sales,
            (select count(*) from payouts where creator_id = $1)::int as payouts`,
    [creatorId]
  );
  if (m.sales || m.payouts) return false;
  // Children first: every one of these tables points at the creator.
  for (const table of ['clicks', 'downloads_daily', 'attributions', 'videos', 'creator_tokens', 'conversions']) {
    await q(`delete from ${table} where creator_id = $1`, [creatorId]);
  }
  await q(`delete from creators where id = $1`, [creatorId]);
  return true;
}

/** Pays out everything that has cleared for one creator. Returns the amount, or 0 if nothing was due. */
export async function markPaid(creatorId, holdDays, note) {
  const rows = await q(
    `with due as (
       select id, commission_usd from conversions
       where creator_id = $1 and status = 'ok' and payout_id is null
         and purchased_at + make_interval(days => $2::int) <= now()
     ), p as (
       insert into payouts (creator_id, amount_usd, note)
       select $1, sum(commission_usd), $3 from due having sum(commission_usd) > 0
       returning id, amount_usd
     ), u as (
       update conversions set payout_id = (select id from p)
       where id in (select id from due) and exists (select 1 from p)
       returning id
     )
     select amount_usd::float8 as amount from p`,
    [creatorId, holdDays, note || null]
  );
  return rows[0]?.amount || 0;
}
