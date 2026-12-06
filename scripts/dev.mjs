// Local preview and tests: the real API handlers on an in-memory Postgres.
// Run:  npm run dev   then open http://localhost:4173/partners
import http from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sign, X509Certificate } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

/** A throwaway certificate chain so tests can produce "Apple-signed" data. */
async function testSigner() {
  const d = await mkdtemp(join(tmpdir(), 'tt-certs-'));
  const run = (...a) => execFileSync('openssl', a, { cwd: d, stdio: 'pipe' });
  const key = n => run('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', `${n}.key`);
  key('root'); key('inter'); key('leaf');
  run('req', '-x509', '-new', '-key', 'root.key', '-days', '30', '-subj', '/CN=Test Root', '-out', 'root.pem');
  await import('node:fs').then(fs => fs.writeFileSync(join(d, 'ca.ext'), 'basicConstraints=CA:TRUE\n'));
  run('req', '-new', '-key', 'inter.key', '-subj', '/CN=Test Intermediate', '-out', 'inter.csr');
  run('x509', '-req', '-in', 'inter.csr', '-CA', 'root.pem', '-CAkey', 'root.key', '-CAcreateserial', '-days', '30', '-extfile', 'ca.ext', '-out', 'inter.pem');
  run('req', '-new', '-key', 'leaf.key', '-subj', '/CN=Test Leaf', '-out', 'leaf.csr');
  run('x509', '-req', '-in', 'leaf.csr', '-CA', 'inter.pem', '-CAkey', 'inter.key', '-CAcreateserial', '-days', '30', '-out', 'leaf.pem');
  const pem = async n => new X509Certificate(await readFile(join(d, `${n}.pem`)));
  const [leaf, inter, root] = [await pem('leaf'), await pem('inter'), await pem('root')];
  const leafKey = await readFile(join(d, 'leaf.key'), 'utf8');
  globalThis.__TT_JWS_TEST__ = { rootFingerprint: root.fingerprint256, skipOids: true };
  const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  return payload => {
    const input = `${enc({ alg: 'ES256', x5c: [leaf, inter, root].map(c => c.raw.toString('base64')) })}.${enc(payload)}`;
    return `${input}.${sign('sha256', Buffer.from(input), { key: leafKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
  };
}

export async function start(port = 4173) {
  const db = new PGlite();
  globalThis.__TT_DB__ = db;
  process.env.ADMIN_PASSWORD ||= 'dev-password';
  process.env.CRON_SECRET ||= 'dev-cron';
  const signJWS = await testSigner();
  const api = {};
  for (const name of ['go', 'apply', 'me', 'admin', 'purchase', 'apple-notify', 'cron-apple', 'recover']) {
    api[name] = (await import(join(ROOT, 'api', `${name}.js`))).default;
  }
  const server = http.createServer(async (req, res) => {
    const path = decodeURIComponent(req.url.split('?')[0]);
    try {
      if (path.startsWith('/@')) return api.go(req, res);
      if (path === '/get') { req.url = '/api/go?src=qr'; return api.go(req, res); }
      if (path.startsWith('/api/')) {
        const fn = api[path.slice(5)];
        if (!fn) { res.statusCode = 404; return res.end('no such function'); }
        return fn(req, res);
      }
      const rel = path === '/' ? 'index.html' : path.slice(1);
      for (const candidate of [rel, `${rel}.html`, join(rel, 'index.html')]) {
        try {
          const data = await readFile(join(ROOT, candidate));
          res.setHeader('Content-Type', MIME[extname(candidate)] || 'application/octet-stream');
          return res.end(data);
        } catch { /* try the next candidate */ }
      }
      res.statusCode = 404; res.end('not found');
    } catch (e) { console.error(e); res.statusCode = 500; res.end(String(e)); }
  });
  await new Promise(r => server.listen(port, r));
  return { server, db, signJWS, url: `http://localhost:${port}` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await start(Number(process.env.PORT) || 4173);
  console.log(`TwoTake Partners preview: ${url}/partners   (admin password: ${process.env.ADMIN_PASSWORD})`);
}
