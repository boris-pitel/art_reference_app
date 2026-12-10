const entryKeys = { description: 'view', 'catalog-plot': 'view', 'to-watch': 'list', recommendations: 'list', watched: 'list' };

export function catalogueSection(params) {
  const view = params.get('view');
  if (view === 'description') return view;
  if (view === 'catalog-plot' || params.get('isearch')?.trim()) return 'catalog-plot';
  const list = params.get('list');
  return ['to-watch', 'recommendations', 'watched'].includes(list) ? list : 'browse';
}

function storageKey(account, section) {
  return 'frame:library-state:' + JSON.stringify([account.toLowerCase(), section]);
}

export async function getLibraryAccount() {
  if (['localhost', '127.0.0.1', '[::1]'].includes(globalThis.location.hostname)) return 'local';
  try {
    const response = await fetch('/api/auth/session', {signal: AbortSignal.timeout(4000)});
    if (response.ok) return (await response.json()).user?.email ?? '';
  } catch {
    // Filters remain functional if the account cannot be loaded.
  }
  return '';
}

export function restoreLibraryParams(account, section, params, storage) {
  if (!account || [...params.keys()].some(key => key !== entryKeys[section])) return params;
  try {
    const saved = (storage ?? globalThis.sessionStorage).getItem(storageKey(account, section));
    const restored = new URLSearchParams(saved ?? '');
    for (const [key, value] of params) restored.set(key, value);
    return restored;
  } catch {
    return params;
  }
}

export function rememberLibraryParams(account, section, params, storage) {
  if (!account) return;
  try {
    (storage ?? globalThis.sessionStorage).setItem(storageKey(account, section), params.toString());
  } catch {
    // The current URL and filters still work when session storage is unavailable.
  }
}
