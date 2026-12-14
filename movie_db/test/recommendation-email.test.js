import {approveAccounts} from './support/approve.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase} from '../core/database.js';
import {ensureSubjectSchema} from '../enrichment/tmdb-store.js';
import {createRecommendationEmail} from '../core/recommendation-email.js';
import {createApp} from '../server.js';

const config = {user: 'frame.sender@gmail.com', appPassword: 'abcd efgh ijkl mnop', fromName: 'Frame'};
function memoryDb(users = ['alice@example.com', 'bob@example.com', 'carol@example.com']) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE frame_users(email TEXT PRIMARY KEY,first_seen_at INTEGER NOT NULL,last_seen_at INTEGER,last_sign_in_at INTEGER)');
  for (const email of users) db.prepare('INSERT INTO frame_users VALUES(?,1,1,1)').run(email);
  return db;
}
// alice is friends with bob and carol; dave has an account but is nobody's friend.
const friendsOf = email => email === 'alice@example.com' ? ['bob@example.com', 'carol@example.com'] : [];
const movie = {id: 7, title: 'Ashes & <Diamonds>', year: 1958, director: 'Andrzej Wajda', country: 'Poland', runtime_minutes: 103, poster_url: 'https://img.example/p.jpg', description: 'A young Home Army soldier.'};

test('recommendation email goes to a known user with an escaped note, reply-to sender and a Frame link', async () => {
  const sent = [], mail = createRecommendationEmail(memoryDb(), {friendsOf, config, transport: {async sendMail(message) { sent.push(message); }}});
  assert.equal(mail.enabled(), true);
  assert.deepEqual(mail.recipients('Alice@example.com'), ['bob@example.com', 'carol@example.com']);
  const result = await mail.send({sender: 'alice@example.com', recipient: 'BOB@example.com', movie, note: 'You <must> see it', origin: 'https://movies.example.com/'});
  assert.deepEqual(result, {sent: true, to: 'bob@example.com', movieId: 7, remainingToday: 19});
  const [message] = sent;
  assert.equal(message.to, 'bob@example.com');
  assert.equal(message.replyTo, 'alice@example.com');
  assert.deepEqual(message.from, {name: 'alice@example.com via Frame', address: 'frame.sender@gmail.com'});
  assert.equal(message.subject, 'alice@example.com recommends Ashes & <Diamonds> (1958)');
  assert.match(message.text, /https:\/\/movies\.example\.com\/\?movie=7/);
  assert.match(message.text, /You <must> see it/);
  assert.match(message.html, /Ashes &amp; &lt;Diamonds&gt;/);
  assert.match(message.html, /You &lt;must&gt; see it/);
  assert.doesNotMatch(message.html, /<must>|<Diamonds>/);
});

test('recommendation email rejects unknown, self, duplicate and over-limit sends and stays off without credentials', async () => {
  let at = 1_000_000, sends = 0;
  const db = memoryDb(), mail = createRecommendationEmail(db, {friendsOf, config, dailyLimit: 2, now: () => at, transport: {async sendMail() { sends++; }}});
  const send = (recipient, extra = {}) => mail.send({sender: 'alice@example.com', recipient, movie, origin: 'https://m.example', ...extra});
  await assert.rejects(send('stranger@example.com'), {statusCode: 400});
  await assert.rejects(send('dave@example.com'), {statusCode: 400});
  await assert.rejects(send('alice@example.com'), {statusCode: 400});
  await assert.rejects(send('bob@example.com', {note: 'x'.repeat(501)}), {statusCode: 400});
  await send('bob@example.com');
  await assert.rejects(send('bob@example.com'), {statusCode: 409});
  await send('carol@example.com', {movie: {...movie, id: 8}});
  await assert.rejects(send('carol@example.com', {movie: {...movie, id: 9}}), {statusCode: 429});
  at += 86_400_001;
  await send('bob@example.com');
  assert.equal(sends, 3);

  const failing = createRecommendationEmail(memoryDb(), {friendsOf, config, transport: {async sendMail() { throw new Error('535 auth'); }}});
  const originalError = console.error; console.error = () => {};
  try { await assert.rejects(failing.send({sender: 'alice@example.com', recipient: 'bob@example.com', movie, origin: 'https://m.example'}), {statusCode: 502}); }
  finally { console.error = originalError; }

  const off = createRecommendationEmail(memoryDb(), {friendsOf, env: {}});
  assert.equal(off.enabled(), false);
  await assert.rejects(off.send({sender: 'alice@example.com', recipient: 'bob@example.com', movie, origin: 'https://m.example'}), {statusCode: 503});
});

test('recommendation email API requires sign-in and same origin, lists other users and sends the canonical film', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'frame-recommend-email-')), path = join(folder, 'movies.sqlite'), db = openDatabase(path);
  ensureSubjectSchema(db);
  db.exec("INSERT INTO movies(id,title,year,director,content_type) VALUES(1,'Ashes and Diamonds',1958,'Andrzej Wajda','film')");
  db.close();
  const sent = [];
  approveAccounts(path,'alice@example.com','bob@example.com');const app = createApp(path, {identity: {localEmail: 'owner@example.com'}, accounts: {config: {mode: 'frame', publicOrigin: 'https://movies.example.com'}, provider: {async confirm(email) { return {email, providerId: email}; }}},
    recommendationEmail: {config, transport: {async sendMail(message) { sent.push(message); }}}, downloadWorker: false, intelligentSearch: {close() {}}});
  app.listen(0, '127.0.0.1'); await once(app, 'listening');
  const base = `http://127.0.0.1:${app.address().port}`;
  const call = (route, cookie, method = 'GET', body, origin = base) => fetch(base + route, {method, headers: {'x-forwarded-for': '203.0.113.5', ...(origin.startsWith('https:') ? {Host: 'movies.example.com'} : {}), ...(cookie ? {Cookie: cookie} : {}), ...(method === 'GET' ? {} : {'Content-Type': 'application/json', Origin: origin})}, ...(body ? {body: JSON.stringify(body)} : {})});
  const login = async email => (await call('/api/auth/confirm', null, 'POST', {accessToken: email})).headers.get('set-cookie').split(';')[0];
  try {
    const alice = await login('alice@example.com'), bob = await login('bob@example.com');
    assert.deepEqual((await (await call('/api/recommendations/email-recipients', alice)).json()).recipients, [], 'another account is not listed before becoming a friend');
    assert.equal((await call('/api/recommendations/1/email', alice, 'POST', {to: 'bob@example.com'})).status, 400);
    assert.equal((await call('/api/friends/request', alice, 'POST', {email: 'bob@example.com'})).status, 200);
    assert.equal((await call('/api/friends/accept', bob, 'POST', {email: 'alice@example.com'})).status, 200);
    assert.equal((await call('/api/recommendations/email-recipients')).status, 401);
    assert.deepEqual(await (await call('/api/recommendations/email-recipients', alice)).json(), {enabled: true, recipients: ['bob@example.com']});
    assert.equal((await call('/api/recommendations/1/email', alice, 'POST', {to: 'bob@example.com'}, 'https://evil.example')).status, 403);
    assert.equal((await call('/api/recommendations/999/email', alice, 'POST', {to: 'bob@example.com'})).status, 404);
    assert.equal((await call('/api/recommendations/1/email', alice, 'GET')).status, 405);
    const ok = await call('/api/recommendations/1/email', alice, 'POST', {to: 'bob@example.com', note: 'Watch this'});
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).to, 'bob@example.com');
    assert.equal(sent.length, 2);
    assert.equal(sent[0].to, 'bob@example.com');assert.match(sent[0].text, /https:\/\/movies\.example\.com\/friends/);
    assert.match(sent[1].text, /https:\/\/movies\.example\.com\/\?movie=1/);
    assert.equal((await call('/api/recommendations/1/email', alice, 'POST', {to: 'bob@example.com'})).status, 409);
  } finally { app.close(); await once(app, 'close'); rmSync(folder, {recursive: true, force: true}); }
});
