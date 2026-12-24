import { type Email, kinoFallbackSender } from './message.ts';

/// Sends one email through Resend. [key] keeps a retried hook call from
/// sending the same email twice.
export async function deliver(email: Email, apiKey: string, key: string, fetcher: typeof fetch = fetch): Promise<void> {
  const send = (from: string, idempotencyKey: string) => fetcher('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({ ...email, from, to: [email.to] }),
    signal: AbortSignal.timeout(2000),
  });
  let response = await send(email.from, key);
  if (response.status === 403 && email.from.includes('@kinolantern.com')) {
    console.warn('Resend refused the kinolantern.com sender; using the shared address.');
    response = await send(kinoFallbackSender, `${key}-shared`);
  }
  // The status only: Resend's message can repeat the recipient's address.
  if (!response.ok) throw new Error(`Resend answered ${response.status}.`);
}
