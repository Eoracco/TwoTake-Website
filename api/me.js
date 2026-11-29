// A creator's own numbers. The private dashboard link carries the token.
import { q } from './_lib/db.js';
import { handler, send, query, bearer, sha256, HttpError } from './_lib/http.js';
import { getSettings, publicTerms, SITE } from './_lib/settings.js';
import { balances } from './_lib/ledger.js';
import { ensureSchema } from './_lib/schema.js';

export default handler(async (req, res) => {
  const token = bearer(req);
  if (!token) throw new HttpError(401, 'Open your private dashboard link.');
  await ensureSchema();
  const [me] = await q(`select id, handle, code, name, status from creators where token_hash = $1`, [sha256(token)]);
  if (!me) throw new HttpError(401, 'This dashboard link is no longer valid. Ask us for a new one.');

  const days = [7, 30, 90].includes(Number(query(req).days)) ? Number(query(req).days) : 30;
  const s = await getSettings();

  const series = await q(
    `select to_char(d.day, 'YYYY-MM-DD') as day,
       (select count(*) from clicks c where c.creator_id = $1 and c.day = d.day::date and not c.is_bot)::int as clicks,
       coalesce((select dl.count from downloads_daily dl where dl.creator_id = $1 and dl.day = d.day::date), 0)::int as downloads
     from generate_series(current_date - ($2::int - 1), current_date, interval '1 day') as d(day)
     order by d.day`,
    [me.id, days]
  );
  const [totals] = await q(
    `select count(distinct original_transaction_id) filter (where status in ('ok','trial','review','none'))::int as customers,
            coalesce(sum(commission_usd) filter (where status = 'ok'), 0)::float8 as earned
     from conversions
     where creator_id = $1 and environment = 'Production' and purchased_at >= current_date - ($2::int - 1)`,
    [me.id, days]
  );
  const conversions = await q(
    `select to_char(purchased_at, 'YYYY-MM-DD') as date, plan, commission_usd::float8 as commission, status,
            payout_id is not null as paid,
            purchased_at + make_interval(days => $2::int) <= now() as cleared,
            to_char(purchased_at + make_interval(days => $2::int), 'YYYY-MM-DD') as clears_on,
            transaction_id like '%:refund' as adjustment
     from conversions
     where creator_id = $1 and environment = 'Production' and status <> 'none'
     order by purchased_at desc limit 100`,
    [me.id, s.hold_days]
  );
  const payouts = await q(
    `select to_char(paid_at, 'YYYY-MM-DD') as date, amount_usd::float8 as amount from payouts
     where creator_id = $1 order by paid_at desc limit 24`,
    [me.id]
  );
  const [sync] = await q(`select to_char(max(day), 'YYYY-MM-DD') as through from downloads_daily`);

  send(res, 200, {
    creator: { name: me.name, handle: me.handle, code: me.code, status: me.status, link: `${SITE}/@${me.handle}` },
    terms: publicTerms(s),
    days,
    series,
    totals: {
      clicks: series.reduce((a, r) => a + r.clicks, 0),
      downloads: series.reduce((a, r) => a + r.downloads, 0),
      customers: totals.customers,
      earned: totals.earned,
    },
    downloads_through: sync?.through || null,
    conversions,
    balance: await balances(me.id, s.hold_days),
    payouts,
  });
});
