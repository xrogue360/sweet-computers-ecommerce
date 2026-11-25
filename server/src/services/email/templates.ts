/**
 * Polished, inline-styled HTML email templates (email clients ignore <style> blocks
 * inconsistently). Every dynamic value is HTML-escaped. Brand details come from settings.
 */
export interface Brand {
  storeName: string;
  logoUrl: string;
  supportEmail: string;
  supportPhone: string;
  address: string;
  appUrl: string;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const NAVY = '#0B1B3F';
const BLUE = '#1D4ED8';

function layout(brand: Brand, opts: { preheader: string; heading: string; bodyHtml: string; cta?: { label: string; url: string } }) {
  const name = escapeHtml(brand.storeName);
  const logo = brand.logoUrl
    ? `<img src="${escapeHtml(brand.logoUrl)}" alt="${name}" height="40" style="display:block;height:40px;border:0">`
    : `<span style="font:700 20px/1.2 Arial,Helvetica,sans-serif;color:#fff">${name}</span>`;
  const cta = opts.cta
    ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:28px 0"><tr><td style="border-radius:8px;background:${BLUE}">
         <a href="${escapeHtml(opts.cta.url)}" style="display:inline-block;padding:14px 28px;font:600 15px Arial,Helvetica,sans-serif;color:#fff;text-decoration:none;border-radius:8px">${escapeHtml(opts.cta.label)}</a>
       </td></tr></table>
       <p style="margin:0 0 8px;font:13px/1.5 Arial,Helvetica,sans-serif;color:#64748b">If the button doesn't work, copy this link into your browser:<br>
       <a href="${escapeHtml(opts.cta.url)}" style="color:${BLUE};word-break:break-all">${escapeHtml(opts.cta.url)}</a></p>`
    : '';
  const contact = [brand.supportEmail, brand.supportPhone].filter(Boolean).map(escapeHtml).join(' · ');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(opts.heading)}</title></head>
<body style="margin:0;padding:0;background:#f1f5f9">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(opts.preheader)}</span>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f5f9;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:${NAVY};padding:20px 32px">${logo}</td></tr>
<tr><td style="padding:32px">
  <h1 style="margin:0 0 16px;font:700 22px/1.3 Arial,Helvetica,sans-serif;color:${NAVY}">${escapeHtml(opts.heading)}</h1>
  <div style="font:15px/1.6 Arial,Helvetica,sans-serif;color:#334155">${opts.bodyHtml}</div>
  ${cta}
</td></tr>
<tr><td style="padding:20px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;font:12px/1.6 Arial,Helvetica,sans-serif;color:#64748b">
  ${name}${brand.address ? `<br>${escapeHtml(brand.address)}` : ''}${contact ? `<br>${contact}` : ''}
</td></tr>
</table></td></tr></table></body></html>`;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export function verificationEmail(brand: Brand, firstName: string, url: string): RenderedEmail {
  return {
    subject: `Verify your email for ${brand.storeName}`,
    html: layout(brand, {
      preheader: 'Confirm your email address to finish setting up your account.',
      heading: 'Confirm your email address',
      bodyHtml: `<p>Hi ${escapeHtml(firstName)},</p><p>Please confirm your email address so we can send you order updates and keep your account secure. This link expires in 48 hours.</p>`,
      cta: { label: 'Verify email', url },
    }),
    text: `Hi ${firstName},\n\nConfirm your email address (link expires in 48 hours):\n${url}\n\n${brand.storeName}`,
  };
}

export function welcomeEmail(brand: Brand, firstName: string): RenderedEmail {
  return {
    subject: `Welcome to ${brand.storeName}`,
    html: layout(brand, {
      preheader: 'Your account is ready.',
      heading: `Welcome, ${firstName}!`,
      bodyHtml: `<p>Your ${escapeHtml(brand.storeName)} account is ready. You can track orders, save items to your wishlist and check out faster.</p>`,
      cta: { label: 'Start shopping', url: brand.appUrl },
    }),
    text: `Welcome, ${firstName}!\n\nYour ${brand.storeName} account is ready: ${brand.appUrl}`,
  };
}

export function passwordResetEmail(brand: Brand, firstName: string, url: string): RenderedEmail {
  return {
    subject: `Reset your ${brand.storeName} password`,
    html: layout(brand, {
      preheader: 'Use this link to choose a new password.',
      heading: 'Reset your password',
      bodyHtml: `<p>Hi ${escapeHtml(firstName)},</p><p>We received a request to reset your password. This link expires in 1 hour and can be used once.</p><p>If you didn't ask for this, you can ignore this email — your password won't change.</p>`,
      cta: { label: 'Choose a new password', url },
    }),
    text: `Hi ${firstName},\n\nReset your password (expires in 1 hour):\n${url}\n\nIf you didn't request this, ignore this email.`,
  };
}

export function passwordChangedEmail(brand: Brand, firstName: string): RenderedEmail {
  const support = brand.supportEmail || brand.supportPhone;
  return {
    subject: `Your ${brand.storeName} password was changed`,
    html: layout(brand, {
      preheader: 'Security notice for your account.',
      heading: 'Your password was changed',
      bodyHtml: `<p>Hi ${escapeHtml(firstName)},</p><p>The password for your account was just changed and other devices were signed out.</p>${
        support ? `<p>If this wasn't you, contact us immediately at ${escapeHtml(support)}.</p>` : `<p>If this wasn't you, reset your password right away.</p>`
      }`,
    }),
    text: `Hi ${firstName},\n\nYour password was changed and other devices were signed out. If this wasn't you, contact support immediately.`,
  };
}

export function staffInviteEmail(brand: Brand, firstName: string, roleName: string, url: string): RenderedEmail {
  return {
    subject: `You’ve been added to the ${brand.storeName} team`,
    html: layout(brand, {
      preheader: 'Set your password to access the admin dashboard.',
      heading: `Welcome to the team, ${firstName}`,
      bodyHtml: `<p>You’ve been given <strong>${escapeHtml(roleName)}</strong> access to the ${escapeHtml(brand.storeName)} admin dashboard.</p><p>Choose a password to activate your account. This link expires in 72 hours and can be used once.</p>`,
      cta: { label: 'Set my password', url },
    }),
    text: `Hi ${firstName},\n\nYou've been given ${roleName} access to the ${brand.storeName} admin dashboard. Set your password (link expires in 72 hours):\n${url}`,
  };
}

/** Generic branded email: escaped paragraphs and an optional button. */
export function basicEmail(
  brand: Brand,
  opts: { subject: string; heading: string; paragraphs: string[]; cta?: { label: string; url: string }; preheader?: string },
): RenderedEmail {
  return {
    subject: opts.subject,
    html: layout(brand, {
      preheader: opts.preheader ?? opts.paragraphs[0] ?? opts.heading,
      heading: opts.heading,
      bodyHtml: opts.paragraphs.map((p) => `<p style="white-space:pre-line">${escapeHtml(p)}</p>`).join(''),
      cta: opts.cta,
    }),
    text: [opts.heading, '', ...opts.paragraphs, ...(opts.cta ? ['', `${opts.cta.label}: ${opts.cta.url}`] : [])].join('\n'),
  };
}
