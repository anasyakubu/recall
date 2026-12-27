import type { Mail } from './drivers/mail.js';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
function layout(o: { heading: string; lines: string[]; action?: { label: string; url: string }; footer?: { text: string; url?: string; label?: string } }) {
  const text = [o.heading, '', ...o.lines, ...(o.action ? ['', `${o.action.label}: ${o.action.url}`] : []), ...(o.footer ? ['', o.footer.text, ...(o.footer.url ? [`${o.footer.label}: ${o.footer.url}`] : [])] : []), '', 'Recall'].join('\n');
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#f3f3f6;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#14121f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" style="max-width:520px;background:#fff;border-radius:20px" cellpadding="0" cellspacing="0">
<tr><td style="background:#faee3c;border-radius:20px 20px 0 0;padding:20px 32px;font-weight:700;font-size:18px">Recall</td></tr>
<tr><td style="padding:32px"><h1 style="margin:0 0 16px;font-size:26px;line-height:1.15">${esc(o.heading)}</h1>${o.lines.map((l) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.55;color:#565266">${esc(l)}</p>`).join('')}
${o.action ? `<p style="margin:24px 0 0"><a href="${esc(o.action.url)}" style="display:inline-block;background:#14121f;color:#fff;text-decoration:none;font-weight:600;padding:14px 24px;border-radius:999px">${esc(o.action.label)}</a></p>` : ''}</td></tr>
${o.footer ? `<tr><td style="padding:0 32px 28px;font-size:13px;line-height:1.5;color:#6f6b80">${esc(o.footer.text)}${o.footer.url ? ` <a href="${esc(o.footer.url)}" style="color:#3d4ee0">${esc(o.footer.label!)}</a>` : ''}</td></tr>` : ''}
</table></td></tr></table></body></html>`;
  return { text, html };
}

export const verifyMail = (to: string, url: string): Mail => ({ to, subject: 'Confirm your email for Recall', ...layout({ heading: 'Confirm your email', lines: ['Open this link to finish setting up your account. It works for 24 hours.'], action: { label: 'Confirm email', url }, footer: { text: 'If you did not sign up for Recall, you can ignore this email.' } }) });
export const existsMail = (to: string, url: string): Mail => ({ to, subject: 'You already have a Recall account', ...layout({ heading: 'You already have an account', lines: ['Someone, probably you, tried to sign up with this address. Sign in instead, or reset your password if you have forgotten it.'], action: { label: 'Sign in', url }, footer: { text: 'If this was not you, nothing has changed and there is nothing to do.' } }) });
export const resetMail = (to: string, url: string): Mail => ({ to, subject: 'Reset your Recall password', ...layout({ heading: 'Choose a new password', lines: ['This link works for one hour, and only once. Using it signs you out on every device.'], action: { label: 'Reset password', url }, footer: { text: 'If you did not ask for this, your password is still safe and you can ignore this email.' } }) });
export const reminderMail = (to: string, due: number, url: string, unsubscribeUrl: string, oneClickUrl: string): Mail => ({
  to, subject: `${due} ${due === 1 ? 'card is' : 'cards are'} due today`,
  headers: { 'List-Unsubscribe': `<${oneClickUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  ...layout({ heading: `${due} ${due === 1 ? 'card is' : 'cards are'} ready to review`, lines: ['Reviewing them today keeps the gaps growing.'], action: { label: 'Start review', url }, footer: { text: 'You get this because study reminders are on.', url: unsubscribeUrl, label: 'Turn off email reminders' } }),
});
