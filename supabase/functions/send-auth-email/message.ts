/// Pure parts of the Send Email hook: which product an email is for, what it
/// says, and whether the request really came from Supabase Auth.

export type Email = { from: string; to: string; subject: string; html: string; text: string };

const senders = {
  kino: 'Kino Lantern <noreply@kinolantern.com>',
  painter: 'Painter Reference <noreply@painterreference.com>',
};
/// Used if Resend refuses the kinolantern.com sender, so that a problem with
/// that domain never stops anyone from registering.
export const kinoFallbackSender = 'Kino Lantern <noreply@painterreference.com>';

const kinoHosts = new Set(['kinolantern.com', 'www.kinolantern.com', 'movies.painterreference.com']);

export function productFor(payload: any): 'kino' | 'painter' {
  const { user, email_data: data } = payload;
  try {
    if (kinoHosts.has(new URL(data.redirect_to).hostname)) return 'kino';
  } catch { /* No usable address: decide from the account below. */ }
  // The library's technical name is still "Frame".
  return data.email_action_type === 'signup' && user.user_metadata?.signup_application === 'Frame'
    ? 'kino' : 'painter';
}

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/// The wording matches the templates saved in the Supabase dashboard, which
/// take over again if the hook is switched off.
export function buildEmails(payload: any, supabaseUrl: string): Email[] {
  const { user, email_data: data } = payload;
  const from = senders[productFor(payload)];
  const link = (hash: string, type: string) => {
    if (!hash) throw new Error('The email has no link token.');
    const url = new URL('/auth/v1/verify', supabaseUrl);
    url.search = new URLSearchParams({ token: hash, type, redirect_to: data.redirect_to || data.site_url || '' }).toString();
    return url.href;
  };
  const withLink = (to: string, subject: string, lines: string[], url: string, label: string, after: string[] = []): Email => {
    if (!to) throw new Error('The email has no recipient.');
    return {
      from, to, subject,
      html: `<h2>${escape(subject)}</h2>\n` + lines.map((l) => `<p>${escape(l)}</p>\n`).join('') +
        `<p><a href="${escape(url)}">${escape(label)}</a></p>\n` + after.map((l) => `<p>${escape(l)}</p>\n`).join(''),
      text: [subject, ...lines, `${label}: ${url}`, ...after].join('\n\n'),
    };
  };
  const withCode = (subject: string, heading: string, lines: string[], after: string[] = []): Email => {
    if (!user.email || !data.token) throw new Error('The email has no recipient or code.');
    return {
      from, to: user.email, subject,
      html: `<h2>${escape(heading)}</h2>\n` + lines.map((l) => `<p>${escape(l)}</p>\n`).join('') +
        `<p><strong>${escape(data.token)}</strong></p>\n` + after.map((l) => `<p>${escape(l)}</p>\n`).join(''),
      text: [heading, ...lines, data.token, ...after].join('\n\n'),
    };
  };

  switch (data.email_action_type) {
    case 'signup':
      return [withLink(user.email, 'Confirm your email address',
        ['Follow the link below to confirm this email address and finish signing up.'],
        link(data.token_hash, 'signup'), 'Confirm email address')];
    case 'magiclink':
    case 'email':
      return [withLink(user.email, 'Your sign-in link',
        ['Follow the link below to sign in. This link expires shortly and can only be used once.'],
        link(data.token_hash, data.email_action_type), 'Sign in')];
    case 'invite':
      return [withLink(user.email, "You've been invited",
        ["You've been invited to create an account. Follow the link below to accept."],
        link(data.token_hash, 'invite'), 'Accept invitation')];
    case 'recovery':
      return [withCode('Reset your password', 'Reset your password',
        ['We received a request to reset your password.',
          'Enter this eight-digit code on the page where you asked for it:'],
        ["If you didn't request this, you can safely ignore this email."])];
    case 'reauthentication':
      return [withCode(`${data.token} is your verification code`, 'Your verification code',
        ['Use the code below to verify your identity. It expires shortly.'])];
    case 'email_change': {
      const change = (to: string, hash: string) => withLink(to, 'Confirm your new email address',
        [`Follow the link below to confirm ${user.new_email} as your new email address.`],
        link(hash, 'email_change'), 'Confirm new email address',
        ["If you didn't request this change, you can safely ignore this email."]);
      // Supabase's names are reversed: token_hash_new belongs to the CURRENT
      // address and token_hash to the new one.
      const emails = [change(user.new_email, data.token_hash)];
      if (data.token_hash_new && user.email) emails.push(change(user.email, data.token_hash_new));
      return emails;
    }
    default:
      throw new Error(`No email is defined for "${data.email_action_type}".`);
  }
}

/// Standard Webhooks signature check. [secret] is "v1,whsec_<base64>".
export async function isGenuine(secret: string, headers: Headers, body: string, now = Date.now()): Promise<boolean> {
  const id = headers.get('webhook-id'), timestamp = headers.get('webhook-timestamp');
  const signatures = headers.get('webhook-signature');
  if (!secret || !id || !timestamp || !signatures) return false;
  if (!(Math.abs(now / 1000 - Number(timestamp)) <= 300)) return false;
  const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  try {
    const key = await crypto.subtle.importKey('raw', bytes(secret.replace(/^v1,whsec_/, '')),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const signed = new TextEncoder().encode(`${id}.${timestamp}.${body}`);
    for (const signature of signatures.split(' ')) {
      const [version, value] = signature.split(',');
      if (version === 'v1' && value && await crypto.subtle.verify('HMAC', key, bytes(value), signed)) return true;
    }
  } catch { /* A malformed secret or signature is not genuine. */ }
  return false;
}
