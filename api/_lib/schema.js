import { q } from './db.js';

const VERSION = 4;

const STATEMENTS = [
  `create table if not exists settings (key text primary key, value jsonb not null)`,
  `create table if not exists creators (
     id serial primary key,
     handle text unique not null,
     code text unique not null,
     name text not null,
     email text not null,
     channel text,
     niche text,
     paypal text,
     status text not null default 'pending',
     token_hash text unique not null,
     ip_hash text,
     created_at timestamptz not null default now()
   )`,
  `create table if not exists clicks (
     id bigserial primary key,
     creator_id int not null references creators(id),
     ts timestamptz not null default now(),
     day date not null default current_date,
     ip_hash text,
     is_bot boolean not null default false,
     ua text
   )`,
  `create index if not exists clicks_creator_day on clicks (creator_id, day)`,
  `create table if not exists downloads_daily (
     creator_id int not null references creators(id),
     day date not null,
     count int not null,
     primary key (creator_id, day)
   )`,
  `create table if not exists attributions (
     original_transaction_id text primary key,
     creator_id int not null references creators(id),
     created_at timestamptz not null default now()
   )`,
  `create table if not exists payouts (
     id serial primary key,
     creator_id int not null references creators(id),
     amount_usd numeric(10,2) not null,
     paid_at timestamptz not null default now(),
     note text
   )`,
  `create table if not exists conversions (
     id bigserial primary key,
     creator_id int not null references creators(id),
     transaction_id text unique not null,
     original_transaction_id text not null,
     product_id text not null,
     plan text not null,
     purchased_at timestamptz not null,
     price_milli bigint,
     currency text,
     base_usd numeric(10,2) not null default 0,
     commission_usd numeric(10,2) not null default 0,
     environment text not null default 'Production',
     status text not null default 'ok',
     payout_id int references payouts(id),
     created_at timestamptz not null default now()
   )`,
  `create index if not exists conversions_creator on conversions (creator_id, purchased_at)`,
  `create index if not exists conversions_original on conversions (original_transaction_id)`,
  // v2: where a creator posts, e.g. {"tiktok":"maya","youtube":"mayafilms"}
  `alter table creators add column if not exists channels jsonb`,
  // v3: videos a creator posted about TwoTake, submitted for the owner to look at
  `create table if not exists videos (
     id serial primary key,
     creator_id int not null references creators(id),
     url text not null,
     platform text not null,
     status text not null default 'pending',
     created_at timestamptz not null default now(),
     reviewed_at timestamptz,
     unique (creator_id, url)
   )`,
  `create table if not exists sync_log (
     id serial primary key,
     ts timestamptz not null default now(),
     kind text not null,
     ok boolean not null,
     detail text
   )`,
  // v4: extra dashboard keys sent by email (the first key stays in creators.token_hash),
  // and a count of recovery emails so one mailbox or one network cannot be flooded
  `create table if not exists creator_tokens (
     token_hash text primary key,
     creator_id int not null references creators(id),
     created_at timestamptz not null default now()
   )`,
  `create table if not exists mail_log (
     id serial primary key,
     ts timestamptz not null default now(),
     kind text not null,
     email_hash text not null,
     ip_hash text not null
   )`,
  `create index if not exists mail_log_recent on mail_log (kind, ts)`,
];

let ready = false;

/**
 * Makes sure the tables exist before a function touches them, so the public
 * pages work from the first request instead of waiting for an admin sign-in.
 * Once a running instance has checked, later calls cost nothing.
 */
export async function ensureSchema() {
  if (ready) return;
  await migrate();
  ready = true;
}

/** Creates the tables on first use. Cheap to call: one query when already set up. */
export async function migrate() {
  try {
    const rows = await q(`select value from settings where key = 'schema_version'`);
    if (rows[0] && Number(rows[0].value) >= VERSION) return false;
  } catch {
    // settings table does not exist yet
  }
  for (const s of STATEMENTS) await q(s);
  await q(
    `insert into settings (key, value) values ('schema_version', $1::jsonb)
     on conflict (key) do update set value = excluded.value`,
    [JSON.stringify(VERSION)]
  );
  return true;
}
