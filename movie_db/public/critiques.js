import {criticLinks} from './critic-links.js';

function el(tag, text, className) { const node = document.createElement(tag); if (text != null) node.textContent = text; if (className) node.className = className; return node; }
function external(text, href, className) { const link = el('a', text, className); link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer'; return link; }
const safeHref = value => { try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : null; } catch { return null; } };
const languageNames = { en: 'English', ru: 'Russian' };
const formatDate = value => value ? new Date(value).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '';

// "Reviews & criticism" in the details card: links to critic sites, plus an optional AI search for articles.
export function critiqueSection(movie, { fetcher, isCurrent = () => true }) {
  const section = el('section', null, 'critiques');
  section.setAttribute('aria-label', 'Reviews and criticism');
  section.append(el('h3', 'Reviews & criticism'));
  const links = criticLinks(movie);
  for (const group of ['English', 'Russian']) {
    const row = el('p', null, 'critic-links');
    row.append(el('span', group === 'English' ? 'English' : 'Russian', 'critic-links-label'));
    for (const link of links.filter(item => item.group === group)) row.append(external(link.label + ' ↗', link.url));
    section.append(row);
  }

  const ai = el('div', null, 'critique-ai');
  const button = el('button', 'Find critic articles with AI', 'text-button critique-search'); button.type = 'button';
  const note = el('p', 'Sends the title, year and director to OpenAI, which searches the web for reviews and essays in English and Russian. Takes up to a minute; each link is opened to check it.', 'similar-note');
  const status = el('p', null, 'critique-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const list = el('ol', null, 'critique-list');
  ai.append(button, note, status, list); ai.hidden = true; section.append(ai);

  function show(result) {
    list.replaceChildren();
    if (!result) { status.textContent = ''; button.textContent = 'Find critic articles with AI'; return; }
    const languages = ['en', 'ru'].map(code => [code, result.articles.filter(article => article.language === code).length]).filter(([, count]) => count);
    status.textContent = result.articles.length
      ? `${result.articles.length} ${result.articles.length === 1 ? 'article' : 'articles'} (${languages.map(([code, count]) => `${count} ${languageNames[code]}`).join(', ')}) · found ${formatDate(result.searchedAt)}`
      : `No critic articles found · searched ${formatDate(result.searchedAt)}`;
    if (result.dropped) status.textContent += ` · ${result.dropped} broken or unrelated ${result.dropped === 1 ? 'link' : 'links'} removed`;
    button.textContent = 'Search again';
    for (const article of result.articles) {
      const href = safeHref(article.url); if (!href) continue;
      const item = el('li', null, 'critique-item');
      item.append(external(article.title || href, href, 'critique-title'));
      item.append(el('p', [article.publication, article.author, article.date, languageNames[article.language]].filter(Boolean).join(' · '), 'card-meta'));
      if (article.summary) item.append(el('p', article.summary, 'critique-summary'));
      if (!article.checked) item.append(el('p', 'Not checked: the site blocks automated visits.', 'similar-note'));
      list.append(item);
    }
  }

  (async () => {
    try {
      const response = await fetcher(`/api/movies/${movie.id}/critiques`, undefined, { background: true });
      if (!response.ok || !isCurrent()) return;
      const data = await response.json();
      ai.hidden = !data.configured && !data.result;
      button.hidden = !data.configured; note.hidden = !data.configured;
      show(data.result);
    } catch { /* The links above still work without the saved search. */ }
  })();

  button.onclick = async () => {
    button.disabled = true; list.replaceChildren(); status.textContent = 'Searching the web for critic articles… this can take up to a minute.';
    try {
      const response = await fetcher(`/api/movies/${movie.id}/critiques`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const data = await response.json().catch(() => ({}));
      if (!isCurrent()) return;
      if (!response.ok) throw new Error(data.error || 'Critic search failed. Try again.');
      show(data.result);
    } catch (error) { if (isCurrent()) status.textContent = error.message; }
    finally { button.disabled = false; }
  };
  return section;
}
