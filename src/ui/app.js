import { createNote, LANGUAGES, taskCommandContent, serializeDocument } from '../../resources/js/notes.js';
import { loadAISettings, saveAISettings, correctionCommandContent, translationCommandContent,
  requestCorrection, requestTranslation, formatCorrection } from '../../resources/js/ai-correction.js';
import { parseImport, exportNotebook, MAX_IMPORT_BYTES } from '../core/notebook.js';
import { openDatabase, NotebookStorage } from '../core/storage.js';
import { NotebookStore } from '../core/store.js';
import { Identity } from '../services/identity.js';
import { SyncService } from '../services/sync.js';
import { element, node, renderNotes } from './render.js';
import { setupPwa } from '../pwa/install.js';

const identity = new Identity(document.querySelector('meta[name="identity-url"]').content);
let store, storage, sync, session;
let apiKey = '', aiSettings, editing, pending = 0, syncTimer, aiController;
let syncAgain = false, synchronizing = false, syncingAccount = null;
let accountTransition = false;
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('note-pwa') : null;
try { aiSettings = loadAISettings(localStorage); } catch { aiSettings = loadAISettings({ getItem: () => null }); }

function message(text, error = false) {
  element('message').textContent = text; element('message').hidden = false; element('message').dataset.error = error;
  if (element('settings').open) element('settings-message').textContent = text;
}
function status(text, error = false) {
  element('sync').textContent = error ? 'À synchroniser' : text;
  element('sync').dataset.error = error;
  if (error) message(text, true);
}
async function perform(action) {
  pending++;
  try { return await action(); } catch (error) { message(error.message, true); }
  finally { pending--; }
}
function confirmAction(text) {
  element('confirm-text').textContent = text;
  const dialog = element('confirm'); dialog.returnValue = 'cancel'; dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true }));
}
function render() {
  renderNotes(store.records, element('search').value, {
    copy: note => perform(async () => { await navigator.clipboard.writeText(note.content); message('Note copiée.'); }),
    edit: note => {
      editing = { ...note, account: store.account };
      for (const key of ['content', 'type', 'language', 'importance']) element(`edit-${key}`).value = note[key];
      element('edit-error').textContent = ''; element('editor').showModal();
    },
    remove: note => perform(async () => {
      const account = store.account;
      if (await confirmAction('Supprimer cette note ? La suppression sera synchronisée sur vos appareils.')) {
        if (account !== store.account) throw new Error('Le compte a changé.');
        await store.edit(note.id, { deleted: true }, note.revision);
      }
    }),
    toggle: (note, completed) => perform(async () => { try { await store.edit(note.id, { completed }, note.revision); } finally { render(); } })
  });
}

function scheduleSync() {
  status(store.account === 'anonymous' ? 'Local' : 'À synchroniser');
  clearTimeout(syncTimer); syncAgain = true;
  syncTimer = setTimeout(() => { void synchronize(); }, 1500);
}
async function synchronize() {
  if (!store || accountTransition || store.account === 'anonymous') return;
  if (!navigator.onLine) { status('Hors ligne'); return; }
  if (synchronizing) { syncAgain = true; return; }
  synchronizing = true; syncAgain = false; syncingAccount = store.account;
  try { await sync.run(store.account); await store.load(); channel?.postMessage({ type: 'saved' }); }
  catch { /* SyncService already reports the failure and preserves pending data. */ }
  finally {
    synchronizing = false; syncingAccount = null;
    if (syncAgain) { clearTimeout(syncTimer); syncTimer = setTimeout(() => { void synchronize(); }, 1500); }
  }
}

function updateAccountUI() {
  const connected = !!session?.authenticated;
  element('account').textContent = connected ? (session.user.name || session.user.email || 'G').slice(0, 1).toUpperCase() : 'N';
  element('account').setAttribute('aria-label', connected ? `Compte ${session.user.email}` : 'Compte Google');
  const matchingAccount = connected && store.account === `google:${session.user.id}`;
  element('account-label').textContent = store.account === 'anonymous' ? 'Carnet local anonyme — cet appareil uniquement.' :
    matchingAccount ? `${session.user.name || ''} · ${session.user.email}` : 'Carnet du dernier compte — reconnectez ce compte pour synchroniser.';
  element('login').hidden = connected;
  element('logout').hidden = !connected;
  element('drive').hidden = !connected || session.driveConnected;
  element('attach-local').hidden = !matchingAccount;
  element('local-account').hidden = store.account === 'anonymous';
}

async function activateAccount(account) {
  if (account === store.account) return;
  if (pending || aiController || element('draft').value || element('editor').open) {
    throw new Error('Terminez ou conservez votre saisie avant de changer de carnet.');
  }
  const wasTransitioning = accountTransition;
  accountTransition = true;
  try { await store.switchAccount(account); }
  finally { accountTransition = wasTransitioning; }
  try { localStorage.setItem('note.last-account', account); } catch { /* Account contents remain in IndexedDB. */ }
  status(account === 'anonymous' ? 'Local' : 'À synchroniser');
}
async function refreshSession() {
  if (!navigator.onLine || accountTransition) return;
  try {
    const next = await identity.session();
    session = next;
    const account = next.authenticated ? `google:${next.user.id}` : 'anonymous';
    await activateAccount(account);
    updateAccountUI(); await synchronize();
  } catch (error) {
    if (store.account !== 'anonymous') message('Identity indisponible. Le carnet reste accessible localement. ' + error.message, true);
    updateAccountUI();
  }
}

async function submitNote(event) {
  event.preventDefault();
  if (element('submit-note').disabled || accountTransition) return;
  const field = element('draft'); const original = field.value; const account = store.account;
  element('submit-note').disabled = true;
  field.readOnly = true;
  pending++;
  try {
    let content = original, type = element('type').value;
    const task = type === 'text' ? taskCommandContent(content) : null;
    if (task !== null) { type = 'task'; content = task; }
    const correction = type === 'text' ? correctionCommandContent(content) : null;
    const translation = type === 'text' ? translationCommandContent(content) : null;
    if (correction !== null || translation !== null) {
      if (!navigator.onLine) throw new Error('L’IA nécessite une connexion. Votre saisie est conservée.');
      if (!aiSettings.model) throw new Error('Configurez l’API et le modèle dans les paramètres.');
      aiController = new AbortController(); element('ai-progress').hidden = false;
      const timer = setTimeout(() => aiController?.abort(), 30000);
      try {
        const options = { signal: aiController.signal };
        content = translation ? await requestTranslation(translation.phrase, translation.language, aiSettings, apiKey, options)
          : formatCorrection(await requestCorrection(correction, aiSettings, apiKey, options));
      } finally { clearTimeout(timer); }
    }
    if (account !== store.account) throw new Error('Compte modifié : la saisie est conservée.');
    await store.add(createNote({ content, type, language: element('language').value, importance: element('importance').value }));
    field.value = ''; element('type').value = 'text'; element('importance').value = 'normal'; element('language').hidden = true;
  } catch (error) { message(error.message, true); }
  finally {
    pending--; aiController = null; field.readOnly = false; element('submit-note').disabled = false;
    element('ai-progress').hidden = true; field.focus();
  }
}

function download(legacy = false) {
  const text = legacy ? serializeDocument(store.records.filter(note => !note.deleted)) : exportNotebook(store.records);
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = node('a'); link.href = url; link.download = `note-${new Date().toISOString().slice(0, 10)}${legacy ? '-v2' : ''}.json`;
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function openSettings() {
  for (const key of ['url', 'model', 'format']) element(`ai-${key}`).value = aiSettings[key];
  element('ai-key').value = apiKey; updateAccountUI(); element('settings').showModal();
}

function wireEvents() {
  for (const id of ['language', 'edit-language']) {
    for (const language of LANGUAGES) { const option = node('option', '', language); option.value = language; element(id).append(option); }
  }
  element('composer').addEventListener('submit', submitNote);
  element('type').addEventListener('change', () => { element('language').hidden = element('type').value !== 'code'; });
  element('draft').addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !event.ctrlKey && !event.metaKey) {
      event.preventDefault(); element('composer').requestSubmit();
    }
  });
  element('ai-cancel').onclick = () => aiController?.abort();
  element('search-toggle').onclick = () => {
    element('search-panel').hidden = !element('search-panel').hidden;
    element('search-toggle').setAttribute('aria-expanded', !element('search-panel').hidden);
    if (!element('search-panel').hidden) element('search').focus();
    else { element('search').value = ''; render(); }
  };
  element('search').oninput = render;
  element('settings-open').onclick = element('account').onclick = openSettings;
  for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => element(button.dataset.close).close();
  element('settings').addEventListener('close', () => { element('ai-key').value = ''; });
  element('theme').onclick = () => window.nicolabzTheme.toggle();
  element('sync').onclick = () => { if (store.account === 'anonymous') openSettings(); else void synchronize(); };
  for (const [id, drive] of [['login', false], ['drive', true]]) element(id).onclick = () => {
    if (!navigator.onLine) { message('Connexion Internet nécessaire.', true); return; }
    if (pending || element('draft').value || element('editor').open) { message('Enregistrez votre saisie avant la connexion.', true); return; }
    location.assign(identity.loginUrl(location.origin + '/', drive));
  };
  element('logout').onclick = async () => {
    if (pending || synchronizing || element('draft').value || element('editor').open) { message('Terminez la saisie ou la synchronisation avant de vous déconnecter.', true); return; }
    accountTransition = true;
    try { await identity.logout(); session = null; apiKey = ''; await activateAccount('anonymous'); updateAccountUI(); channel?.postMessage({ type: 'session' }); }
    catch (error) { message(error.message, true); }
    finally { accountTransition = false; }
  };
  element('local-account').onclick = () => perform(async () => {
    // This navigation is explicit; a pending draft must stay in its current account.
    if (pending > 1 || element('draft').value || element('editor').open) throw new Error('Terminez votre saisie avant de changer de carnet.');
    await store.switchAccount('anonymous'); updateAccountUI(); status('Local');
  });
  element('attach-local').onclick = () => perform(async () => {
    const account = store.account;
    if (account !== `google:${session?.user?.id}`) throw new Error('Reconnectez le compte de ce carnet avant d’associer des notes.');
    const local = await storage.read('anonymous');
    if (!local.records.length) { message('Le carnet local est vide.'); return; }
    if (!await confirmAction(`Copier les notes du carnet local vers ${session.user.email} et les synchroniser sur Drive ? Le carnet local sera conservé.`)) return;
    if (store.account !== account || account !== `google:${session?.user?.id}`) throw new Error('Le compte a changé.');
    await store.import(local.records, exportNotebook(local.records)); message('Notes copiées. Le carnet local est conservé.');
  });
  element('import').onclick = () => element('import-file').click();
  element('import-file').onchange = () => perform(async () => {
    const file = element('import-file').files[0]; const account = store.account;
    try {
      if (!file) return;
      if (file.size > MAX_IMPORT_BYTES) throw new Error('Import limité à 20 Mio.');
      const text = await file.text(); const notes = parseImport(text);
      if (account !== store.account) throw new Error('Le compte a changé. Réessayez l’import.');
      await store.import(notes, text); message(`${notes.length} notes importées. Le fichier source est conservé en sauvegarde locale.`);
    } finally { element('import-file').value = ''; }
  });
  element('export').onclick = () => perform(() => download());
  element('export-v2').onclick = () => perform(() => download(true));
  element('ai-settings').onsubmit = event => {
    event.preventDefault();
    try {
      aiSettings = saveAISettings(localStorage, { url: element('ai-url').value, model: element('ai-model').value, format: element('ai-format').value });
      apiKey = element('ai-key').value; element('ai-key').value = ''; message('Paramètres IA enregistrés. La clé reste en mémoire.');
    } catch (error) { message(error.message, true); }
  };
  element('edit-form').onsubmit = async event => {
    event.preventDefault(); pending++;
    try {
      if (editing.account !== store.account) throw new Error('Le compte a changé.');
      const changes = {};
      for (const key of ['content', 'type', 'language', 'importance']) changes[key] = element(`edit-${key}`).value;
      if (!changes.content.trim()) throw new Error('Une note ne peut pas être vide.');
      changes.completed = editing.completed ?? false;
      await store.edit(editing.id, changes, editing.revision); element('editor').close();
    } catch (error) { element('edit-error').textContent = error.message; }
    finally { pending--; }
  };
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') for (const menu of document.querySelectorAll('.nz-dropdown[open]')) menu.open = false;
    if (!(event.ctrlKey || event.metaKey) || document.querySelector('dialog[open]')) return;
    if (event.key.toLowerCase() === 's') { event.preventDefault(); void perform(() => download()); }
    if (event.key.toLowerCase() === 'o') { event.preventDefault(); element('import-file').click(); }
    if (event.key.toLowerCase() === 'k') { event.preventDefault(); if (element('search-panel').hidden) element('search-toggle').click(); else element('search').focus(); }
  });
  document.addEventListener('click', event => {
    for (const menu of document.querySelectorAll('.nz-dropdown[open]')) if (!menu.contains(event.target) || event.target.closest('button')) menu.open = false;
  });
  window.addEventListener('beforeunload', event => {
    if (pending || element('draft').value || element('editor').open) { event.preventDefault(); event.returnValue = ''; }
  });
  window.addEventListener('offline', () => status('Hors ligne'));
  window.addEventListener('online', () => { void refreshSession(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void refreshSession(); });
  channel?.addEventListener('message', event => {
    if (event.data?.type === 'session') void refreshSession();
    else void perform(() => store.load());
  });
}

async function start() {
  storage = new NotebookStorage(await openDatabase());
  let account = 'anonymous';
  try { const saved = localStorage.getItem('note.last-account'); if (saved?.startsWith('google:')) account = saved; } catch { /* Default to anonymous. */ }
  store = new NotebookStore(storage, account);
  sync = new SyncService(storage, identity, (text, error) => {
    if (store.account === syncingAccount) status(text, error);
  });
  wireEvents(); store.addEventListener('change', render);
  store.addEventListener('saved', () => { channel?.postMessage({ type: 'saved' }); scheduleSync(); });
  await store.load(); updateAccountUI(); status(navigator.onLine ? 'Local' : 'Hors ligne');
  setupPwa({ canReload: () => !pending && !element('draft').value && !element('editor').open, message });
  void refreshSession();
}
start().catch(error => { element('composer').inert = true; message(`Stockage indisponible : ${error.message}. Aucune note ne sera ajoutée sans sauvegarde.`, true); });
