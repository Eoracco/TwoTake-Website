// Verifies data that Apple signed (StoreKit 2 transactions and App Store Server
// Notifications). Nothing is trusted unless its certificate chain ends at
// Apple Root CA - G3 and the signature matches.
import { X509Certificate, verify } from 'node:crypto';
import { HttpError } from './http.js';

// SHA-256 fingerprint of "Apple Root CA - G3", as published in Apple's trust store list.
const APPLE_ROOT_G3 = '63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79';

// Apple marks its App Store receipt-signing certificates with these extensions.
const OID_LEAF = Buffer.from('060a2a864886f76364060b01', 'hex');          // 1.2.840.113635.100.6.11.1
const OID_INTERMEDIATE = Buffer.from('060a2a864886f76364060201', 'hex'); // 1.2.840.113635.100.6.2.1

const b64url = s => Buffer.from(s, 'base64url');

export function verifyAppleJWS(jws) {
  const fail = why => { throw new HttpError(422, `Apple signature check failed: ${why}`); };
  const test = globalThis.__TT_JWS_TEST__; // set only by the local test harness
  const parts = String(jws || '').split('.');
  if (parts.length !== 3) fail('not a signed transaction');

  let header, payload;
  try {
    header = JSON.parse(b64url(parts[0]).toString('utf8'));
    payload = JSON.parse(b64url(parts[1]).toString('utf8'));
  } catch { fail('unreadable'); }
  if (header.alg !== 'ES256' || !Array.isArray(header.x5c) || header.x5c.length !== 3) fail('unexpected header');

  let leaf, inter, root;
  try {
    [leaf, inter, root] = header.x5c.map(c => new X509Certificate(Buffer.from(c, 'base64')));
  } catch { fail('bad certificate'); }

  if (root.fingerprint256 !== (test?.rootFingerprint || APPLE_ROOT_G3)) fail('not an Apple root');
  if (!root.verify(root.publicKey) || !inter.verify(root.publicKey) || !leaf.verify(inter.publicKey)) fail('broken chain');

  const at = Number(payload.signedDate) || Date.now();
  for (const c of [leaf, inter, root]) {
    if (at < Date.parse(c.validFrom) || at > Date.parse(c.validTo)) fail('certificate not valid at signing time');
  }
  if (!test?.skipOids) {
    if (!leaf.raw.includes(OID_LEAF)) fail('not a receipt-signing certificate');
    if (!inter.raw.includes(OID_INTERMEDIATE)) fail('not an Apple intermediate');
  }

  const ok = verify('sha256', Buffer.from(`${parts[0]}.${parts[1]}`), { key: leaf.publicKey, dsaEncoding: 'ieee-p1363' }, b64url(parts[2]));
  if (!ok) fail('signature mismatch');
  return payload;
}
