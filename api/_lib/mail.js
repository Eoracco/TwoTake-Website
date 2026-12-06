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

/** Sends one email: plain text always, plus the designed version when given. Resolves to { ok, detail } and never rejects. */
export async function sendMail(settings, { to, subject, text, html, replyTo }) {
  if (!mailKeySet()) return { ok: false, detail: 'RESEND_API_KEY is not set' };
  if (!EMAIL.test(String(to || ''))) return { ok: false, detail: 'No valid address to send to' };
  const message = { from: sender(settings), to: [to], subject, text };
  if (html) message.html = html;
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

// ---------- the look ----------
// One layout for every email: warm paper, a white card, the app icon, a title, a few labelled
// lines and at most one button. Tables and inline styles only, because mail apps ignore the rest.

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,'SF Mono',Menlo,Consolas,monospace";
const INK = '#1d1d1f', MUTED = '#6e6e73', GOLD = '#a87a1e', PAPER = '#f6f1e7', LINE = '#ece6d8';

/**
 * rows: [label, value, link?, 'code'?] shown as a small table.  button: { label, url }.
 * notes: short paragraphs under the button.  Every string is escaped here, so callers pass plain text.
 */
function page({ preview, title, lead, rows = [], button, notes = [] }) {
  const row = ([label, value, link, kind], i) => `
            <tr>
              <td style="padding:12px 0;${i ? `border-top:1px solid ${LINE};` : ''}font:500 13px/1.4 ${FONT};color:${MUTED};white-space:nowrap;vertical-align:top;width:1%;padding-right:20px">${esc(label)}</td>
              <td style="padding:12px 0;${i ? `border-top:1px solid ${LINE};` : ''}font:${kind === 'code' ? `700 16px/1.4 ${MONO}` : `600 15px/1.4 ${FONT}`};color:${INK};${kind === 'code' ? 'letter-spacing:.06em;' : ''}word-break:break-word">${link ? `<a href="${esc(link)}" style="color:${INK};text-decoration:underline;text-decoration-color:#c9bfa8">${esc(value)}</a>` : esc(value)}</td>
            </tr>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${esc(title)}</title>
</head>
<body style="margin:0;padding:0;background:${PAPER}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${PAPER}">${esc(preview || lead || '')}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER}">
  <tr><td align="center" style="padding:36px 16px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
      <tr><td style="padding:0 4px 18px">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td style="vertical-align:middle"><img src="https://${SITE}/assets/email-icon.png" width="36" height="36" alt="" style="display:block;border-radius:9px"></td>
          <td style="vertical-align:middle;padding-left:10px;font:700 16px/1 ${FONT};color:${INK};letter-spacing:-.01em">TwoTake <span style="font-weight:500;color:${GOLD}">Creators</span></td>
        </tr></table>
      </td></tr>
      <tr><td style="background:#ffffff;border-radius:22px;padding:34px 32px 30px;border:1px solid ${LINE}">
        <h1 style="margin:0;font:700 26px/1.15 ${FONT};color:${INK};letter-spacing:-.03em">${esc(title)}</h1>
        ${lead ? `<p style="margin:12px 0 0;font:400 16px/1.5 ${FONT};color:${MUTED}">${esc(lead)}</p>` : ''}
        ${rows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:22px;border-top:1px solid ${LINE};border-bottom:1px solid ${LINE}">${rows.map(row).join('')}
        </table>` : ''}
        ${button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:26px"><tr>
          <td style="border-radius:999px;background:${INK}"><a href="${esc(button.url)}" style="display:inline-block;padding:14px 26px;font:600 15px/1 ${FONT};color:#ffffff;text-decoration:none;border-radius:999px">${esc(button.label)}</a></td>
        </tr></table>` : ''}
        ${notes.map((n, i) => `<p style="margin:${i ? 8 : 24}px 0 0;font:400 14px/1.55 ${FONT};color:${MUTED}">${esc(n)}</p>`).join('\n        ')}
      </td></tr>
      <tr><td style="padding:18px 4px 0;font:400 12px/1.5 ${FONT};color:#9a9384">TwoTake Creators · <a href="https://${SITE}/partners" style="color:#9a9384;text-decoration:underline">${esc(SITE)}/partners</a></td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

const PROFILE = {
  tiktok: v => ['TikTok', `@${v}`, `https://www.tiktok.com/@${v}`],
  instagram: v => ['Instagram', `@${v}`, `https://www.instagram.com/${v}`],
  youtube: v => ['YouTube', v.startsWith('channel/') ? v : `@${v}`, `https://www.youtube.com/${v.startsWith('channel/') ? v : '@' + v}`],
};

// ---------- the emails ----------

/** A sample for the owner, so a wrong key or sender shows up in the admin page instead of at the first sign-up. */
export function testMail(settings) {
  const admin = `https://${SITE}/partners/admin`;
  return sendMail(settings, {
    to: String(settings.notify_email || '').trim(),
    subject: 'TwoTake Creators: test email',
    text: `This is a test from ${SITE}. New creators will be announced to this address.`,
    html: page({
      title: 'Email is working.',
      lead: `This is a test from ${SITE}. When someone joins TwoTake Creators, you will hear about it at this address.`,
      button: { label: 'Open the admin page', url: admin },
    }),
  });
}

/** Tells the owner that someone joined. Replying to it writes to the creator. */
export function ownerNotice(settings, c) {
  const where = Object.entries(c.channels || {}).map(([k, v]) => (PROFILE[k] ? PROFILE[k](v) : ['Other', v, /^https:\/\//i.test(v) ? v : undefined]));
  const link = `https://${SITE}/@${c.handle}`, admin = `https://${SITE}/partners/admin`, code = c.handle.toUpperCase();
  return sendMail(settings, {
    to: String(settings.notify_email || '').trim(),
    replyTo: c.email,
    subject: `New TwoTake creator: ${c.name} (@${c.handle})`,
    text: [
      `${c.name} just joined TwoTake Creators.`,
      '',
      `Email: ${c.email}`,
      ...where.map(([label, value, url]) => `${label}: ${url || value}`),
      '',
      `Link: ${link}`,
      `Code: ${code}`,
      '',
      `Review and approve: ${admin}`,
    ].join('\n'),
    html: page({
      preview: `${c.name} (@${c.handle}) just joined TwoTake Creators.`,
      title: `${c.name} just joined.`,
      lead: 'A new creator signed up. Their link and code already work; take a look and approve them.',
      rows: [['Email', c.email, `mailto:${c.email}`], ...where, ['Link', `${SITE}/@${c.handle}`, link], ['Code', code, undefined, 'code']],
      button: { label: 'Review and approve', url: admin },
      notes: [`Reply to this email to write to ${c.name.split(' ')[0]}.`],
    }),
  });
}

/** Gives a new creator their link, code and private dashboard address to keep. */
export function welcome(settings, c, token) {
  const first = c.name.split(' ')[0], link = `https://${SITE}/@${c.handle}`, dash = `https://${SITE}/partners/dashboard#${token}`, code = c.handle.toUpperCase();
  const share = 'Share your link anywhere. When someone buys TwoTake Pro with your code, you get paid.';
  const video = 'Post a video about TwoTake and add its link in your dashboard. Payouts start once one of your videos is approved.';
  const label = "When you post about TwoTake, label it as sponsored (#ad or the platform's paid-partnership tag).";
  return sendMail(settings, {
    to: c.email,
    replyTo: String(settings.notify_email || '').trim(),
    subject: 'Your TwoTake creator link',
    text: [
      `Hi ${first},`,
      '',
      'You are in. Here is everything you need:',
      '',
      `Your link: ${link}`,
      `Your code: ${code}`,
      '',
      'Your private dashboard (keep this link to yourself):',
      dash,
      '',
      share,
      video,
      label,
      '',
      'TwoTake Creators',
    ].join('\n'),
    html: page({
      preview: `Your link is ${SITE}/@${c.handle} and your code is ${code}.`,
      title: `You are in, ${first}.`,
      lead: 'Your link and your code work right away. Here is everything you need.',
      rows: [['Your link', `${SITE}/@${c.handle}`, link], ['Your code', code, undefined, 'code']],
      button: { label: 'Open my dashboard', url: dash },
      notes: ['The button is your private way in. Keep this email to yourself: anyone who has it can see your numbers.', share, video, label],
    }),
  });
}

/** Sends a creator a fresh way into their dashboard. Their earlier links keep working. */
export function dashboardLink(settings, c, token) {
  const first = c.name.split(' ')[0], dash = `https://${SITE}/partners/dashboard#${token}`;
  const keep = 'Keep it to yourself: anyone who has it can see your numbers.';
  const ignore = 'If you did not ask for this, you can ignore it. Nothing has changed.';
  return sendMail(settings, {
    to: c.email,
    replyTo: String(settings.notify_email || '').trim(),
    subject: 'Your TwoTake dashboard link',
    text: [
      `Hi ${first},`,
      '',
      `Here is a link to your TwoTake creator dashboard (@${c.handle}):`,
      dash,
      '',
      keep,
      ignore,
      '',
      'TwoTake Creators',
    ].join('\n'),
    html: page({
      title: 'Your dashboard link.',
      lead: `Hi ${first}, here is a way back into your TwoTake creator dashboard (@${c.handle}).`,
      button: { label: 'Open my dashboard', url: dash },
      notes: [keep, ignore],
    }),
  });
}
