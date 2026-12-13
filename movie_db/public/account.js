import {trackFrameActivity} from './activity.js';

const $ = id => document.getElementById(id);
let mode = 'login', recoveryToken = null;
function setMode(next) {
  mode = next;
  const registration = mode === 'register', recovery = mode === 'recover';
  const reset = mode === 'reset' || mode === 'reset-code';
  $('account-email').parentElement.hidden = mode === 'reset';
  $('account-email').required = mode !== 'reset';
  $('account-title').textContent = registration ? 'Make yourself at home.' : recovery ? 'Reset your password.' : reset ? 'Choose a new password.' : 'Welcome back.';
  $('account-intro').textContent = registration ? 'Create an account for your own watchlist and categories.' : recovery ? 'Enter your account email and we’ll send a reset code.' : mode === 'reset-code' ? 'Enter the code from your email and choose a new password. This also changes your Painter Reference password.' : mode === 'reset' ? 'Choose a new password. This also changes your Painter Reference password.' : 'Sign in to find your saved films and personal categories.';
  $('password-label').hidden = recovery;
  $('account-password').required = !recovery;
  $('account-password').autocomplete = registration || reset ? 'new-password' : 'current-password';
  $('account-password').minLength = registration || reset ? 10 : 1;
  $('account-password').value = '';
  $('account-confirm-password').value = '';
  $('confirm-password-label').hidden = !reset;
  $('account-confirm-password').required = reset;
  $('code-label').hidden = mode !== 'reset-code';
  $('account-code').required = mode === 'reset-code';
  $('account-code').value = '';
  $('account-submit').textContent = registration ? 'Create account' : recovery ? 'Send reset code' : reset ? 'Save new password' : 'Sign in';
  $('account-register').hidden = mode !== 'login';
  $('account-forgot').hidden = mode !== 'login';
  $('account-have-code').hidden = !recovery;
  $('account-resend').hidden = mode !== 'reset-code';
  $('account-signin').hidden = mode === 'login';
  $('account-status').textContent = '';
}
function destination() {
  const next = new URLSearchParams(location.search).get('next');
  return next && next.startsWith('/') && !next.startsWith('//') && !next.includes('\\') ? next : '/';
}
$('account-register').onclick = () => setMode('register');
$('account-forgot').onclick = () => setMode('recover');
$('account-signin').onclick = () => { recoveryToken = null; setMode('login'); };
$('account-have-code').onclick = () => { setMode('reset-code'); $('account-code').focus(); };
$('account-resend').onclick = () => setMode('recover');
$('account-form').onsubmit = async event => {
  event.preventDefault();
  const button = $('account-submit'), submittedMode = mode, password = $('account-password').value;
  if (['reset', 'reset-code'].includes(mode) && password !== $('account-confirm-password').value) {
    $('account-status').textContent = 'The two passwords do not match.'; return;
  }
  button.disabled = true;
  $('account-status').textContent = mode === 'login' ? 'Signing in…' : 'Please wait…';
  try {
    const body = mode === 'reset' ? {accessToken: recoveryToken, password} : {
      email: $('account-email').value.trim(), ...(mode === 'recover' ? {} : {password}),
      ...(mode === 'reset-code' ? {code: $('account-code').value.trim()} : {})
    };
    const result = await trackFrameActivity(async () => {
      const response = await fetch('/api/auth/' + mode, {method: 'POST', headers: {'Content-Type': 'application/json'}, redirect: 'manual', body: JSON.stringify(body)});
      if (response.type === 'opaqueredirect') throw Error('Please reload this page before signing in.');
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'Unable to complete this request.');
      return data;
    });
    $('account-password').value = '';
    $('account-confirm-password').value = '';
    if (result.signedIn) { location.assign(destination()); return; }
    if (submittedMode === 'recover') {
      setMode('reset-code');
      $('account-status').textContent = 'If an account exists for this email, a reset code has been sent. Enter it above. Use the newest email.';
      $('account-code').focus();
    } else $('account-status').textContent = result.message || 'Check your email for the next step.';
  } catch (error) { $('account-status').textContent = error.message; }
  finally { button.disabled = false; }
};
async function emailCallback() {
  const fragment = new URLSearchParams(location.hash.slice(1)), token = fragment.get('access_token');
  if (!token) return;
  history.replaceState(null, '', location.pathname + location.search);
  if (fragment.get('type') === 'recovery') { recoveryToken = token; setMode('reset'); return; }
  try {
    const result = await trackFrameActivity(async () => {
      const response = await fetch('/api/auth/confirm', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({accessToken: token})});
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'This email link has expired.');
      return data;
    });
    if (!result.signedIn) { $('account-status').textContent = result.message || 'Please sign in.'; return; }
    location.assign(destination());
  } catch (error) { $('account-status').textContent = error.message; }
}
emailCallback();
fetch('/api/auth/config', {redirect: 'manual'}).then(async response => {
  if (!response.ok) return;
  const config = await response.json();
  if (config.note) $('account-service-note').textContent = config.note;
}).catch(() => {});
