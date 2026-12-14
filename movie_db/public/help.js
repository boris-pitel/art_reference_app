// Shows the help text in one language: the one in the address, then the last one chosen, then the browser's.
export const helpLanguages = ['en', 'ru'];
export function chooseHelpLanguage({requested, saved, preferred = []} = {}) {
  for (const value of [requested, saved]) if (helpLanguages.includes(value)) return value;
  for (const value of preferred) {
    const language = String(value).slice(0, 2).toLowerCase();
    if (helpLanguages.includes(language)) return language;
  }
  return 'en';
}

const storageKey = 'frame.help-language';
const titles = {en: 'Help — Kino Lantern', ru: 'Помощь — Kino Lantern'};
function showHelpLanguage(language) {
  document.documentElement.lang = language;
  document.title = titles[language];
  for (const text of document.querySelectorAll('[data-help-text]')) text.hidden = text.dataset.helpText !== language;
  for (const link of document.querySelectorAll('[data-help-language]')) {
    if (link.dataset.helpLanguage === language) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
}

if (globalThis.document) {
  let saved;
  try { saved = localStorage.getItem(storageKey); } catch { /* The switch works without storage. */ }
  // A link to one section says which language it is in.
  const section = /^#(en|ru)-/.exec(location.hash)?.[1];
  showHelpLanguage(chooseHelpLanguage({requested: section ?? new URLSearchParams(location.search).get('lang'), saved, preferred: navigator.languages}));
  if (section) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  for (const link of document.querySelectorAll('[data-help-language]')) link.addEventListener('click', event => {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const language = link.dataset.helpLanguage;
    // Keep the reader in the same section of the other text.
    const current = [...document.querySelectorAll('[data-help-text]:not([hidden]) section')].filter(item => item.getBoundingClientRect().top < 120).at(-1);
    showHelpLanguage(language);
    if (current && scrollY > 200) document.getElementById(language + current.id.slice(2))?.scrollIntoView();
    history.replaceState(null, '', '/help?lang=' + language);
    try { localStorage.setItem(storageKey, language); } catch { /* Not remembered. */ }
  });
}
