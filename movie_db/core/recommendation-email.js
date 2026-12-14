import {readFileSync} from 'node:fs';
import nodemailer from 'nodemailer';

// Sends "I recommend this film" emails between Frame friends through Gmail SMTP.
// Credentials live in data/frame-mail.json (git-ignored) or the environment:
//   {"user": "you@gmail.com", "appPassword": "16-char Google App Password", "fromName": "Frame"}
//   FRAME_SMTP_USER / FRAME_SMTP_APP_PASSWORD / FRAME_SMTP_FROM_NAME
const DAY = 86400000;
const fail = (message, statusCode) => Object.assign(new Error(message), {statusCode});
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
const oneLine = value => String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();

export function createRecommendationEmail(db, {friendsOf, canSee = () => true, configPath, config: injected, transport: injectedTransport, now = Date.now, dailyLimit = 20, env = process.env} = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS frame_recommendation_emails(
    id INTEGER PRIMARY KEY, sender TEXT NOT NULL, recipient TEXT NOT NULL, movie_id INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '', sent_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS frame_recommendation_emails_sender ON frame_recommendation_emails(sender, sent_at);`);
  let transport, transportKey;

  function config() {
    if (injected) return injected;
    let file = {};
    if (configPath) {
      try { file = JSON.parse(readFileSync(configPath, 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT') throw fail('The email configuration needs attention.', 503); }
    }
    return {
      user: oneLine(file.user || env.FRAME_SMTP_USER),
      appPassword: String(file.appPassword || env.FRAME_SMTP_APP_PASSWORD || '').replace(/\s+/g, ''),
      fromName: oneLine(file.fromName || env.FRAME_SMTP_FROM_NAME || 'Kino Lantern'),
    };
  }
  const enabled = () => { const c = config(); return Boolean(c.user && c.appPassword); };
  function mailer() {
    if (injectedTransport) return injectedTransport;
    const c = config(), key = c.user + '\n' + c.appPassword;
    if (transportKey !== key) {
      transport = nodemailer.createTransport({service: 'gmail', auth: {user: c.user, pass: c.appPassword}});
      transportKey = key;
    }
    return transport;
  }
  return {
    enabled,
    // Site notices use the same mailbox.
    deliver(message) { const c = config(); return mailer().sendMail({from: {name: c.fromName || 'Kino Lantern', address: c.user}, ...message}); },
    recipients: sender => friendsOf(sender.trim().toLowerCase()),
    async send({sender, recipient, movie, note = '', origin}) {
      if (!enabled()) throw fail('Recommendation emails are not set up yet.', 503);
      const from = sender.trim().toLowerCase(), to = String(recipient || '').trim().toLowerCase();
      if (!to) throw fail('Choose who should receive the recommendation.', 400);
      if (to === from) throw fail('You cannot send a recommendation to yourself.', 400);
      if (!friendsOf(from).includes(to)) throw fail('You can send recommendations only to your friends on Kino Lantern.', 400);
      if (!canSee(to, movie.id)) throw fail('This film is not available to that person.', 409);
      if (typeof note !== 'string') throw fail('The note must be text.', 400);
      note = note.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();
      if (note.length > 500) throw fail('Keep the note under 500 characters.', 400);
      const at = now();
      const recent = db.prepare('SELECT count(*) n FROM frame_recommendation_emails WHERE sender=? AND sent_at>?').get(from, at - DAY).n;
      if (recent >= dailyLimit) throw fail(`You can send up to ${dailyLimit} recommendation emails a day. Please try again tomorrow.`, 429);
      if (db.prepare('SELECT 1 FROM frame_recommendation_emails WHERE sender=? AND recipient=? AND movie_id=? AND sent_at>?').get(from, to, movie.id, at - DAY))
        throw fail('You already sent this film to that person today.', 409);

      const c = config(), title = oneLine(movie.title), year = movie.year ? ` (${movie.year})` : '';
      const link = `${origin.replace(/\/+$/, '')}/?movie=${movie.id}`;
      const plot = oneLine(movie.description).slice(0, 700);
      const facts = [movie.director && `Directed by ${oneLine(movie.director)}`, movie.country && oneLine(movie.country), movie.runtime_minutes && `${movie.runtime_minutes} min`].filter(Boolean).join(' · ');
      const text = [`${from} recommends a film for you on Kino Lantern:`, '', `${title}${year}`, facts, '', note && `Their note:\n${note}\n`, plot, '', `Open it in Kino Lantern: ${link}`]
        .filter(line => typeof line === 'string').join('\n').replace(/\n{3,}/g, '\n\n');
      const poster = /^https:\/\//.test(movie.poster_url || '') ? `<img src="${escapeHtml(movie.poster_url)}" alt="" width="160" style="float:right;margin:0 0 12px 16px;border-radius:6px">` : '';
      const html = `<div style="font-family:Georgia,serif;max-width:560px;color:#222">
<p style="color:#666">${escapeHtml(from)} recommends a film for you on Kino Lantern</p>
${poster}<h2 style="margin:0 0 4px">${escapeHtml(title)}${escapeHtml(year)}</h2>
${facts ? `<p style="color:#666;margin:0 0 12px">${escapeHtml(facts)}</p>` : ''}
${note ? `<blockquote style="border-left:3px solid #b08d57;margin:12px 0;padding:4px 12px;font-style:italic">${escapeHtml(note).replace(/\n/g, '<br>')}</blockquote>` : ''}
${plot ? `<p>${escapeHtml(plot)}</p>` : ''}
<p style="clear:both"><a href="${escapeHtml(link)}" style="background:#222;color:#fff;padding:8px 14px;border-radius:4px;text-decoration:none">Open in Kino Lantern</a></p>
</div>`;
      // Counted before sending, so overlapping requests cannot pass the same check; a failed send is given back.
      const entry = db.prepare('INSERT INTO frame_recommendation_emails(sender,recipient,movie_id,note,sent_at) VALUES(?,?,?,?,?)').run(from, to, movie.id, note, at).lastInsertRowid;
      try {
        await mailer().sendMail({
          // Gmail only sends as the authenticated account, so the sender appears by name and receives replies.
          from: {name: `${from} via ${c.fromName}`, address: c.user}, to, replyTo: from,
          subject: `${from} recommends ${title}${year}`, text, html,
        });
      } catch (error) {
        db.prepare('DELETE FROM frame_recommendation_emails WHERE id=?').run(entry);
        console.error('Recommendation email failed:', error.message);
        throw fail('The email could not be sent. Please try again later.', 502);
      }
      return {sent: true, to, movieId: movie.id, remainingToday: dailyLimit - recent - 1};
    },
  };
}
