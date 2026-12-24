import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { deliver } from './deliver.ts';
import { buildEmails, isGenuine } from './message.ts';

const base = 'https://project.supabase.co';
const payload = (type, data = {}, user = {}) => ({
  user: { email: 'person@example.com', user_metadata: {}, ...user },
  email_data: { token: '12345678', token_hash: 'hash', redirect_to: 'https://painterreference.com', site_url: 'https://painterreference.com', email_action_type: type, token_new: '', token_hash_new: '', ...data },
});
const kino = { redirect_to: 'https://kinolantern.com/login' };

test('each product sends under its own name', () => {
  for (const type of ['signup', 'magiclink', 'recovery']) {
    const [ours] = buildEmails(payload(type, kino), base), [theirs] = buildEmails(payload(type), base);
    assert.equal(ours.from, 'Kino Lantern <noreply@kinolantern.com>');
    assert.doesNotMatch(ours.subject + ours.html + ours.text, /painter/i);
    assert.equal(theirs.from, 'Painter Reference <noreply@painterreference.com>');
  }
  const frame = { user_metadata: { signup_application: 'Frame' } };
  assert.match(buildEmails(payload('signup', {}, frame), base)[0].from, /^Kino/);
  // Someone who joined through Kino Lantern can still use Painter Reference.
  assert.match(buildEmails(payload('recovery', {}, frame), base)[0].from, /^Painter/);
  assert.match(buildEmails(payload('recovery', { redirect_to: 'https://kinolantern.com.evil.test/' }), base)[0].from, /^Painter/);
});

test('links go to the account service and return to the right site', () => {
  const [email] = buildEmails(payload('signup', kino), base);
  const url = new URL(email.text.match(/https:\S+/)[0]);
  assert.equal(url.origin + url.pathname, base + '/auth/v1/verify');
  assert.deepEqual(Object.fromEntries(url.searchParams), { token: 'hash', type: 'signup', redirect_to: 'https://kinolantern.com/login' });
  assert.ok(email.html.includes('token=hash&#38;type=signup'));
});

test('codes are in the reset and verification emails', () => {
  for (const type of ['recovery', 'reauthentication']) {
    const [email] = buildEmails(payload(type), base);
    assert.match(email.html, /12345678/); assert.match(email.text, /12345678/);
  }
});

test('an address change sends each address its own token', () => {
  const user = { new_email: 'new<b>@example.com' };
  const both = buildEmails(payload('email_change', { token_hash: 'for-new', token_hash_new: 'for-current' }, user), base);
  assert.deepEqual(both.map((e) => [e.to, e.text.match(/token=([\w-]+)/)[1]]), [['new<b>@example.com', 'for-new'], ['person@example.com', 'for-current']]);
  assert.ok(!both[0].html.includes('<b>'));
  assert.equal(buildEmails(payload('email_change', {}, user), base).length, 1);
});

test('unknown or incomplete emails are errors', () => {
  assert.throws(() => buildEmails(payload('something_else'), base));
  assert.throws(() => buildEmails(payload('signup', { token_hash: '' }), base));
  assert.throws(() => buildEmails(payload('recovery', { token: '' }), base));
});

test('only correctly signed, recent requests are accepted', async () => {
  const raw = Buffer.from('a test signing key'), secret = 'v1,whsec_' + raw.toString('base64'), now = 1_800_000_000_000;
  const headers = (body, at = now / 1000) => new Headers({ 'webhook-id': 'one', 'webhook-timestamp': String(at),
    'webhook-signature': 'v1,' + createHmac('sha256', raw).update(`one.${at}.${body}`).digest('base64') });
  assert.equal(await isGenuine(secret, headers('{}'), '{}', now), true);
  assert.equal(await isGenuine(secret, headers('{}'), '{"changed":1}', now), false);
  assert.equal(await isGenuine(secret, headers('{}', now / 1000 - 301), '{}', now), false);
  assert.equal(await isGenuine('v1,whsec_' + Buffer.from('other').toString('base64'), headers('{}'), '{}', now), false);
  assert.equal(await isGenuine('', headers('{}'), '{}', now), false);
  assert.equal(await isGenuine(secret, new Headers(), '{}', now), false);
});

test('a refused Kino Lantern domain falls back to the shared address', async () => {
  const sent = [], fetcher = (statuses) => async (_url, options) => {
    sent.push([JSON.parse(options.body).from, options.headers['Idempotency-Key']]);
    return new Response('{}', { status: statuses.shift() });
  };
  const [ours] = buildEmails(payload('signup', kino), base), [theirs] = buildEmails(payload('signup'), base);
  await deliver(ours, 'key', 'k', fetcher([403, 200]));
  assert.deepEqual(sent, [['Kino Lantern <noreply@kinolantern.com>', 'k'], ['Kino Lantern <noreply@painterreference.com>', 'k-shared']]);
  await assert.rejects(deliver(theirs, 'key', 'k', fetcher([403])), /403/);
  await assert.rejects(deliver(ours, 'key', 'k', fetcher([500])), /500/);
});
