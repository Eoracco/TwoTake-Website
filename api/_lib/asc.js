// Pulls first-time downloads per campaign link from App Store Connect.
// Apple's numbers arrive about two days late, only count people who share
// analytics with developers, and hide very small groups.
import { sign } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { q } from './db.js';
import { APP_ID } from './settings.js';

const API = 'https://api.appstoreconnect.apple.com';

export const ascConfigured = () =>
  Boolean(process.env.ASC_KEY_ID && process.env.ASC_ISSUER_ID && process.env.ASC_PRIVATE_KEY);

function token() {
  const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const input = `${enc({ alg: 'ES256', kid: process.env.ASC_KEY_ID, typ: 'JWT' })}.${enc({
    iss: process.env.ASC_ISSUER_ID, iat: now, exp: now + 900, aud: 'appstoreconnect-v1',
  })}`;
  const key = process.env.ASC_PRIVATE_KEY.replace(/\\n/g, '\n');
  const sig = sign('sha256', Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${input}.${sig}`;
}

async function api(path, init = {}) {
  const res = await fetch(path.startsWith('http') ? path : API + path, {
    ...init,
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`App Store Connect ${res.status} on ${path.split('?')[0]}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

async function all(path) {
  const out = [];
  let next = path;
  for (let i = 0; next && i < 10; i++) {
    const page = await api(next);
    out.push(...(page.data || []));
    next = page.links?.next || null;
  }
  return out;
}

/** Parses Apple's tab-separated report into { 'YYYY-MM-DD|campaign': count } for first-time downloads. */
export function parseDownloads(tsv, into = {}) {
  const lines = tsv.split(/\r?\n/).filter(Boolean);
  if (!lines.length) return into;
  const head = lines[0].split('\t').map(h => h.trim().toLowerCase());
  const col = name => head.indexOf(name);
  const iDate = col('date'), iType = col('download type'), iCamp = col('campaign'), iCount = col('counts');
  if (iDate < 0 || iCamp < 0 || iCount < 0) throw new Error(`Unexpected report columns: ${lines[0].slice(0, 200)}`);
  for (const line of lines.slice(1)) {
    const c = line.split('\t');
    const campaign = (c[iCamp] || '').trim().toLowerCase();
    if (!campaign) continue;
    if (iType >= 0 && !/first/i.test(c[iType] || '')) continue;
    const key = `${c[iDate].trim()}|${campaign}`;
    into[key] = (into[key] || 0) + (Number(c[iCount]) || 0);
  }
  return into;
}

export async function syncDownloads() {
  if (!ascConfigured()) return { ok: false, detail: 'App Store Connect key is not set' };
  try {
    // Apple only produces reports after an ongoing request exists. Creating it is a one-time step.
    let requests = await all(`/v1/apps/${APP_ID}/analyticsReportRequests?filter[accessType]=ONGOING`);
    if (!requests.length) {
      await api('/v1/analyticsReportRequests', {
        method: 'POST',
        body: JSON.stringify({ data: {
          type: 'analyticsReportRequests',
          attributes: { accessType: 'ONGOING' },
          relationships: { app: { data: { type: 'apps', id: APP_ID } } },
        } }),
      });
      return log(true, 'Asked Apple to start producing reports. First data arrives in 1 to 2 days.');
    }

    const reports = await all(`/v1/analyticsReportRequests/${requests[0].id}/reports?limit=200`);
    const report = reports.find(r => /download/i.test(r.attributes?.name || '') && /detailed/i.test(r.attributes?.name || ''));
    if (!report) return log(true, 'Apple has not published the downloads report yet.');

    const instances = (await all(`/v1/analyticsReports/${report.id}/instances?filter[granularity]=DAILY&limit=14`))
      .sort((a, b) => String(a.attributes?.processingDate).localeCompare(String(b.attributes?.processingDate)));

    const creators = await q(`select id, handle from creators`);
    const byHandle = Object.fromEntries(creators.map(c => [c.handle, c.id]));
    let rows = 0;
    for (const inst of instances) {
      const counts = {};
      for (const seg of await all(`/v1/analyticsReportInstances/${inst.id}/segments`)) {
        const file = await fetch(seg.attributes.url);
        if (!file.ok) throw new Error(`Report download failed: ${file.status}`);
        const buf = Buffer.from(await file.arrayBuffer());
        parseDownloads((buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf).toString('utf8'), counts);
      }
      for (const [key, count] of Object.entries(counts)) {
        const [day, campaign] = key.split('|');
        const id = byHandle[campaign];
        if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
        await q(
          `insert into downloads_daily (creator_id, day, count) values ($1, $2::date, $3)
           on conflict (creator_id, day) do update set count = excluded.count`,
          [id, day, count]
        );
        rows++;
      }
    }
    return log(true, `Read ${instances.length} daily reports, updated ${rows} creator-days.`);
  } catch (e) {
    return log(false, String(e.message || e).slice(0, 500));
  }
}

async function log(ok, detail) {
  await q(`insert into sync_log (kind, ok, detail) values ('downloads', $1, $2)`, [ok, detail]);
  return { ok, detail };
}
