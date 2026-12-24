import { deliver } from './deliver.ts';
import { buildEmails, isGenuine } from './message.ts';

/// Supabase Auth "Send Email" hook.
///
/// Kino Lantern and Painter Reference share this project's accounts, and the
/// dashboard allows one sender name for both. This sends each product's
/// account emails under its own name. Switching the hook off in the dashboard
/// (Authentication > Auth Hooks) returns to the built-in templates.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

/// The key must belong to the Resend account that holds both domains. The
/// other functions' RESEND_API_KEY belongs to a different one.
const resendKey = Deno.env.get('AUTH_EMAIL_RESEND_KEY') ?? '';

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const body = await request.text();
  if (!await isGenuine(Deno.env.get('SEND_EMAIL_HOOK_SECRET') ?? '', request.headers, body)) {
    return json({ error: { http_code: 401, message: 'Invalid signature' } }, 401);
  }
  try {
    const emails = buildEmails(JSON.parse(body), Deno.env.get('SUPABASE_URL') ?? '');
    const id = request.headers.get('webhook-id');
    await Promise.all(emails.map((email, i) => deliver(email, resendKey, `auth-${id}-${i}`)));
    return json({});
  } catch (error) {
    console.error('Account email failed:', error instanceof Error ? error.message : 'unknown error');
    return json({ error: { http_code: 500, message: 'The email could not be sent. Please try again.' } }, 500);
  }
});
