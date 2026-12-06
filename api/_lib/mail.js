// Email through Resend. Nothing here throws: a mail problem must never break a sign-up.
import { SITE } from './settings.js';

// Resend's own test sender. It only delivers to the address the Resend account was opened with,
// which is enough to tell the owner about a new creator but not to write to creators.
const TEST_SENDER = 'TwoTake Creators <onboarding@resend.dev>';
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;

export const mailKeySet = () => Boolean((process.env.RESEND_API_KEY || '').trim());

/** The address mail is sent from: the owner's verified sender when set, otherwise the test sender. */
export function sender(settings) {
  const from = String(settings.mail_from || '').trim();
  if (!from) return TEST_SENDER;
  return from.includes('<') ? from : `TwoTake Creators <${from}>`;
}

/** Creators can only be emailed from a sender on the owner's own verified domain. */
export const canMailCreators = settings => mailKeySet() && Boolean(String(settings.mail_from || '').trim());

/** Sends one plain-text email. Resolves to { ok, detail } and never rejects. */
export async function sendMail(settings, { to, subject, text, replyTo }) {
  if (!mailKeySet()) return { ok: false, detail: 'RESEND_API_KEY is not set' };
  if (!EMAIL.test(String(to || ''))) return { ok: false, detail: 'No valid address to send to' };
  const message = { from: sender(settings), to: [to], subject, text };
  if (replyTo && EMAIL.test(replyTo)) message.reply_to = replyTo;
  if (globalThis.__TT_MAIL__) { globalThis.__TT_MAIL__.push(message); return { ok: true, detail: 'captured by the test' }; }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) return { ok: true, detail: 'Sent' };
    return { ok: false, detail: `Resend ${res.status}: ${(await res.text()).slice(0, 300)}` };
  } catch (e) {
    return { ok: false, detail: String(e.message || e).slice(0, 300) };
  }
}

const PROFILE = {
  tiktok: v => `TikTok: https://www.tiktok.com/@${v}`,
  instagram: v => `Instagram: https://www.instagram.com/${v}`,
  youtube: v => `YouTube: https://www.youtube.com/${v.startsWith('channel/') ? v : '@' + v}`,
};

/** Tells the owner that someone joined. Replying to it writes to the creator. */
export function ownerNotice(settings, c) {
  const where = Object.entries(c.channels || {}).map(([k, v]) => (PROFILE[k] ? PROFILE[k](v) : `Other: ${v}`));
  return sendMail(settings, {
    to: String(settings.notify_email || '').trim(),
    replyTo: c.email,
    subject: `New TwoTake creator: ${c.name} (@${c.handle})`,
    text: [
      `${c.name} just joined TwoTake Creators.`,
      '',
      `Email: ${c.email}`,
      ...where,
      '',
      `Link: https://${SITE}/@${c.handle}`,
      `Code: ${c.handle.toUpperCase()}`,
      '',
      `Review and approve: https://${SITE}/partners/admin`,
    ].join('\n'),
  });
}

/** Gives a new creator their link, code and private dashboard address to keep. */
export function welcome(settings, c, token) {
  return sendMail(settings, {
    to: c.email,
    replyTo: String(settings.notify_email || '').trim(),
    subject: 'Your TwoTake creator link',
    text: [
      `Hi ${c.name.split(' ')[0]},`,
      '',
      'You are in. Here is everything you need:',
      '',
      `Your link: https://${SITE}/@${c.handle}`,
      `Your code: ${c.handle.toUpperCase()}`,
      '',
      'Your private dashboard (keep this link to yourself):',
      `https://${SITE}/partners/dashboard#${token}`,
      '',
      'Share your link anywhere. When someone buys TwoTake Pro with your code, you get paid.',
      'Post a video about TwoTake and add its link in your dashboard. Payouts start once one of your videos is approved.',
      "When you post about TwoTake, label it as sponsored (#ad or the platform's paid-partnership tag).",
      '',
      'TwoTake Creators',
    ].join('\n'),
  });
}

/** Sends a creator a fresh way into their dashboard. Their earlier links keep working. */
export function dashboardLink(settings, c, token) {
  return sendMail(settings, {
    to: c.email,
    replyTo: String(settings.notify_email || '').trim(),
    subject: 'Your TwoTake dashboard link',
    text: [
      `Hi ${c.name.split(' ')[0]},`,
      '',
      `Here is a link to your TwoTake creator dashboard (@${c.handle}):`,
      `https://${SITE}/partners/dashboard#${token}`,
      '',
      'Keep it to yourself: anyone who has it can see your numbers.',
      'If you did not ask for this, you can ignore it. Nothing has changed.',
      '',
      'TwoTake Creators',
    ].join('\n'),
  });
}
