import { q } from './db.js';

export const APP_ID = process.env.ASC_APP_ID || '6802524670';
export const BUNDLE_ID = process.env.APP_BUNDLE_ID || 'com.eoracco.twotake';
export const SITE = 'twotake.vercel.app';

/** Which App Store product is which plan. Anything not listed earns no commission. */
export const PRODUCTS = {
  'com.eoracco.twotake.pro.monthly': 'monthly',
  'com.eoracco.twotake.pro.yearly': 'yearly',
  'com.eoracco.twotake.pro.lifetime': 'lifetime',
};

export const DEFAULTS = {
  yearly_pct: 40,
  lifetime_pct: 25,
  monthly_pct: 40,
  monthly_months: 12,   // how many paid months of a monthly plan earn commission
  hold_days: 30,        // wait this long before an earning can be paid out (refund window)
  min_payout: 25,
  apple_fee_pct: 15,    // Apple's cut. 15 on the Small Business Program, otherwise 30
  price_yearly: null,   // USD list prices. When set they are the base for commission
  price_lifetime: null,
  price_monthly: null,
  viewer_perk: '',      // shown to creators, e.g. "1 month of Pro free"
  notify_email: '',     // the owner's address: gets a note each time someone joins
  mail_from: '',        // sender on the owner's verified domain. Empty = owner notes only
};

const TEXT = new Set(['viewer_perk', 'notify_email', 'mail_from']);
const NUMERIC = new Set(Object.keys(DEFAULTS).filter(k => !TEXT.has(k)));
const NULLABLE = new Set(['price_yearly', 'price_lifetime', 'price_monthly']);

export async function getSettings() {
  const rows = await q(`select value from settings where key = 'program'`);
  return { ...DEFAULTS, ...(rows[0]?.value || {}) };
}

export async function saveSettings(input) {
  const current = await getSettings();
  const next = { ...current };
  for (const [k, v] of Object.entries(input || {})) {
    if (!(k in DEFAULTS)) continue;
    if (NUMERIC.has(k)) {
      if ((v === null || v === '') && NULLABLE.has(k)) { next[k] = null; continue; }
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) continue;
      next[k] = /_pct$/.test(k) ? Math.min(100, n) : n;
    } else {
      next[k] = String(v ?? '').trim().slice(0, 80);
    }
  }
  await q(
    `insert into settings (key, value) values ('program', $1::jsonb)
     on conflict (key) do update set value = excluded.value`,
    [JSON.stringify(next)]
  );
  return next;
}

/** What a creator earns on one paid transaction of this plan, given a USD base price. */
export function commissionFor(settings, plan, baseUsd) {
  if (baseUsd == null) return 0;
  const net = baseUsd * (1 - settings.apple_fee_pct / 100);
  return Math.round(net * settings[`${plan}_pct`]) / 100;
}

/** Program terms that are safe to show publicly. */
export function publicTerms(s) {
  const plans = ['yearly', 'lifetime', 'monthly'].map(plan => ({
    plan,
    pct: s[`${plan}_pct`],
    example: s[`price_${plan}`] != null ? commissionFor(s, plan, s[`price_${plan}`]) : null,
  }));
  return {
    plans,
    monthly_months: s.monthly_months,
    hold_days: s.hold_days,
    min_payout: s.min_payout,
    viewer_perk: s.viewer_perk,
  };
}
