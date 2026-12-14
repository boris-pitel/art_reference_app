// "Email" button for the Recommendations tab: sends one film to a friend on Frame.
function el(tag, text, className) { const node = document.createElement(tag); if (text != null) node.textContent = text; if (className) node.className = className; return node; }

export function createRecommendEmail({fetcher = fetch, doc = document} = {}) {
  let recipientsRequest;
  const loadRecipients = () => recipientsRequest ??= fetcher('/api/recommendations/email-recipients')
    .then(async response => { if (!response.ok) throw new Error('Could not load your friends.'); return response.json(); })
    .catch(error => { recipientsRequest = undefined; throw error; });

  let dialog;
  function ensureDialog() {
    if (dialog?.isConnected) return dialog;
    dialog = doc.createElement('dialog');
    dialog.id = 'recommend-email-dialog';
    dialog.className = 'recommend-email-dialog';
    dialog.setAttribute('aria-labelledby', 'recommend-email-title');
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    doc.body.append(dialog);
    return dialog;
  }

  async function open(movie) {
    const box = ensureDialog();
    const close = el('button', '×', 'close'); close.type = 'button'; close.setAttribute('aria-label', 'Close'); close.onclick = () => box.close();
    const title = el('h2', 'Email this recommendation'); title.id = 'recommend-email-title';
    const subject = el('p', movie.title + (movie.year ? ` (${movie.year})` : ''), 'recommend-email-movie');
    const status = el('p', 'Loading your friends…', 'recommend-email-status'); status.setAttribute('role', 'status');
    box.replaceChildren(close, title, subject, status);
    if (!box.open) box.showModal();
    let data;
    try { data = await loadRecipients(); }
    catch (error) { status.textContent = error.message; return; }
    if (!data.enabled) { status.textContent = 'Recommendation emails are not set up yet. Ask the catalogue owner to add the Gmail sender.'; return; }
    if (!data.recipients.length) { const link = el('a', 'Add a friend'); link.href = '/friends'; status.replaceChildren('You can send recommendations to your friends on Kino Lantern. ', link, ' to get started.'); return; }

    const form = el('form', null, 'recommend-email-form');
    const toLabel = el('label', 'Send to');
    const to = el('select'); to.name = 'to'; to.required = true;
    to.append(Object.assign(el('option', 'Choose a friend'), {value: ''}), ...data.recipients.map(email => Object.assign(el('option', email), {value: email})));
    toLabel.append(to);
    const noteLabel = el('label', 'Personal note (optional)');
    const note = el('textarea'); note.name = 'note'; note.maxLength = 500; note.rows = 4; note.placeholder = 'Why you think they will like it';
    noteLabel.append(note);
    const submit = el('button', 'Send email', 'watchlist-button'); submit.type = 'submit';
    form.append(toLabel, noteLabel, submit);
    status.textContent = '';
    box.insertBefore(form, status);
    to.focus();
    form.onsubmit = async event => {
      event.preventDefault();
      if (!to.value) { status.textContent = 'Choose who should receive the recommendation.'; return; }
      submit.disabled = true; status.textContent = 'Sending…';
      try {
        const response = await fetcher(`/api/recommendations/${movie.id}/email`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({to: to.value, note: note.value})});
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'The email could not be sent. Please try again.');
        status.textContent = `Sent to ${result.to}.`;
        form.reset();
      } catch (error) { status.textContent = error.message; }
      finally { submit.disabled = false; }
    };
  }

  return {
    open,
    button(movie) {
      const button = el('button', '✉ Email recommendation', 'text-button recommend-email-button'); button.type = 'button';
      button.setAttribute('aria-label', `Email ${movie.title} to a friend`);
      button.onclick = event => { event.stopPropagation(); open({id: movie.workId ?? movie.id, title: movie.title, year: movie.year}); };
      return button;
    },
  };
}
