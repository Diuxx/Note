import { createNote, LANGUAGES, taskCommandContent, serializeDocument } from '../../resources/js/notes.js';
import { loadAISettings, saveAISettings, correctionCommandContent, translationCommandContent,
  requestCorrection, requestTranslation, formatCorrection } from '../../resources/js/ai-correction.js';
import { parseImport, exportNotebook, MAX_IMPORT_BYTES } from '../core/notebook.js';
import { openDatabase, NotebookStorage } from '../core/storage.js';
import { NotebookStore } from '../core/store.js';
import { Identity } from '../services/identity.js';
import { SyncService, withSyncLock } from '../services/sync.js';
import { element, node, renderNotes } from './render.js';
import { setupPwa } from '../pwa/install.js';
import { googleAccount, savedAccount, rememberAccount, accountAfterSession, renderAccount } from './account.js';
import { SyncController } from './sync-controller.js';

const identity = new Identity(document.querySelector('meta[name="identity-url"]').content);
let store, storage, syncController, session;
let apiKey = '', aiSettings, editing, pending = 0, aiController;
let accountTransition = false;
let refreshInProgress = false;
let sessionGeneration = 0;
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
  if (accountTransition) { message('Changement de carnet en cours.'); return; }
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
      if (accountTransition) return;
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

function updateAccountUI() {
  renderAccount(store.account, session);
}

async function activateAccount(account) {
  if (account === store.account) return;
  if (pending || aiController || syncController.running || element('draft').value || element('editor').open) {
    throw new Error('Terminez ou conservez votre saisie avant de changer de carnet.');
  }
  const wasTransitioning = accountTransition;
  accountTransition = true;
  try {
    await store.switchAccount(account);
    syncController.clearQueue();
  }
  finally { accountTransition = wasTransitioning; }
  rememberAccount(window, account);
  status(account === 'anonymous' ? 'Local' : 'À synchroniser');
}
async function refreshSession() {
  if (!navigator.onLine || accountTransition || refreshInProgress) return;
  refreshInProgress = true;
  const generation = sessionGeneration;
  try {
    const next = await identity.session();
    if (generation !== sessionGeneration || accountTransition) return;
    if (googleAccount(session) && googleAccount(session) !== googleAccount(next)) apiKey = '';
    session = next;
    const url = new URL(location.href);
    const fromLogin = url.searchParams.get('auth') === 'connected';
    await activateAccount(accountAfterSession(store.account, next, fromLogin));
    if (fromLogin) {
      url.searchParams.delete('auth');
      history.replaceState(null, '', url);
    }
    updateAccountUI();
    if (googleAccount(session) === store.account) void syncController.run();
    else if (store.account !== 'anonymous') status('Compte à reconnecter');
  } catch (error) {
    if (store.account !== 'anonymous') message('Identity : ' + error.message, true);
    updateAccountUI();
  } finally { refreshInProgress = false; }
}

async function selectAccount(account) {
  try {
    if (accountTransition) return;
    await activateAccount(account);
    updateAccountUI();
    if (googleAccount(session) === account) await syncController.run();
  } catch (error) { message(error.message, true); }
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
  element('sync').onclick = () => { if (store.account === 'anonymous') openSettings(); else void syncController.run(); };
  for (const [id, drive] of [['login', false], ['drive', true]]) element(id).onclick = () => {
    if (!navigator.onLine) { message('Connexion Internet nécessaire.', true); return; }
    if (accountTransition || pending || syncController.running || element('draft').value || element('editor').open) { message('Terminez la saisie ou la synchronisation avant la connexion.', true); return; }
    location.assign(identity.loginUrl(location.origin + '/', drive));
  };
  element('logout').onclick = async () => {
    if (accountTransition || pending || syncController.running || element('draft').value || element('editor').open) { message('Terminez la saisie ou la synchronisation avant de vous déconnecter.', true); return; }
    accountTransition = true;
    sessionGeneration++;
    try {
      await withSyncLock(() => identity.logout());
      session = null; apiKey = '';
      await activateAccount('anonymous');
      updateAccountUI();
      channel?.postMessage({ type: 'session' });
    }
    catch (error) { message(error.message, true); }
    finally { accountTransition = false; }
  };
  element('local-account').onclick = () => selectAccount('anonymous');
  element('google-account').onclick = () => {
    const account = googleAccount(session);
    if (account) void selectAccount(account);
  };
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
      const text = await file.text(); const notes = await parseImport(text);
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
    event.preventDefault();
    if (accountTransition) return;
    pending++;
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
  store = new NotebookStore(storage, savedAccount(window));
  const sync = new SyncService(storage, identity, (text, error) => {
    if (store.account === syncController.account) status(text, error);
  });
  syncController = new SyncController({ store, sync, status, canSync: () => !accountTransition,
    onChange: () => channel?.postMessage({ type: 'saved' }) });
  wireEvents(); store.addEventListener('change', render);
  store.addEventListener('saved', () => { channel?.postMessage({ type: 'saved' }); syncController.schedule(); });
  await store.load(); updateAccountUI(); status(navigator.onLine ? 'Local' : 'Hors ligne');
  setupPwa({ canReload: () => !pending && !accountTransition && !syncController.running && !element('draft').value && !element('editor').open, message });
  void refreshSession();
}
start().catch(error => { element('composer').inert = true; message(`Stockage indisponible : ${error.message}. Aucune note ne sera ajoutée sans sauvegarde.`, true); });
