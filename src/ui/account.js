import { element } from './render.js';

const KEY = 'note.last-account';

export function googleAccount(session) {
  return session?.authenticated && session.user?.id ? `google:${session.user.id}` : null;
}

export function savedAccount(host) {
  try {
    const saved = host.localStorage.getItem(KEY);
    return saved?.startsWith('google:') ? saved : 'anonymous';
  } catch {
    return 'anonymous';
  }
}

export function rememberAccount(host, account) {
  try { host.localStorage.setItem(KEY, account); }
  catch { /* IndexedDB contents are unaffected by unavailable preferences. */ }
}

export function accountAfterSession(current, session, fromLogin = false) {
  const account = googleAccount(session);
  if (fromLogin && account) return account;
  // A refresh must not select the Google notebook over an explicit local choice.
  // Never keep another authenticated user's notebook selected after a switch.
  if (account && current !== 'anonymous' && current !== account) return 'anonymous';
  return current;
}

export function renderAccount(account, session) {
  const connected = googleAccount(session);
  const matching = connected === account;
  element('account').textContent = connected ? (session.user.name || session.user.email || 'G').slice(0, 1).toUpperCase() : 'N';
  element('account').setAttribute('aria-label', connected ? `Compte ${session.user.email}` : 'Compte Google');
  element('account-label').textContent = account === 'anonymous' ? 'Carnet local anonyme — cet appareil uniquement.' :
    matching ? `${session.user.name || ''} · ${session.user.email}` : 'Carnet du dernier compte — reconnectez ce compte pour synchroniser.';
  element('login').hidden = !!connected;
  element('logout').hidden = !connected;
  element('drive').hidden = !connected || session.driveConnected;
  element('attach-local').hidden = !matching;
  element('local-account').hidden = account === 'anonymous';
  element('google-account').hidden = !connected || matching;
}
