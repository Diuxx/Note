import { createNote, groupNotes, serializeDocument, validateDocument, localDateKey, LANGUAGES, taskCommandContent } from './notes.js';
import { highlightCode } from './highlight.js';
import { FileStorage } from './file-storage.js';
import { AI_CONTEXT, CORRECTION_SCHEMA, TRANSLATION_CONTEXT, TRANSLATION_SCHEMA, loadAISettings, saveAISettings,
  correctionCommandContent, translationCommandContent, requestCorrection, requestTranslation, formatCorrection } from './ai-correction.js';

const element = id => document.getElementById(id);
const storage = new FileStorage();
const state = {
  notes: [], dirty: false, busy: false, fileName: null,
  draftType: 'text', draftLanguage: 'bash', draftImportance: 'normal',
  editingId: null, correcting: false
};
let aiSettings;
try { aiSettings = loadAISettings(window.localStorage); }
catch { aiSettings = loadAISettings({ getItem: () => null }); }
let apiKey = '';
let correctionController = null;
const importanceNames = { normal: 'Normale', info: 'Information', important: 'Importante', critical: 'Critique' };
const languageNames = { bash: 'Bash / Git', powershell: 'PowerShell', javascript: 'JavaScript', typescript: 'TypeScript', json: 'JSON', sql: 'SQL', python: 'Python', html: 'HTML', css: 'CSS', plain: 'Autre' };
const dateFormatter = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const timeFormatter = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
let toastTimer;
let menuContext = null;

function showToast(message, error = false) {
  const toast = element('toast');
  toast.textContent = message;
  toast.dataset.error = String(error);
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 2800);
}

function setDirty(dirty = true) {
  state.dirty = dirty;
  document.title = `${dirty ? '● ' : ''}Daily Notes${state.fileName ? ` — ${state.fileName}` : ''}`;
}

function textNode(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function adjustHeight(textarea) {
  textarea.style.height = 'auto';
  textarea.style.height = `${Math.max(21, textarea.scrollHeight)}px`;
}

function resetDraft() {
  element('new-note').value = '';
  state.draftType = 'text';
  state.draftLanguage = 'bash';
  state.draftImportance = 'normal';
  element('draft-completed').checked = false;
  updateDraftAppearance();
  adjustHeight(element('new-note'));
}

function updateDraftAppearance() {
  const draft = element('draft');
  draft.className = `draft priority-${state.draftImportance}`;
  draft.dataset.type = state.draftType;
  element('draft-completed').hidden = state.draftType !== 'task';
  element('new-note').placeholder = state.draftType === 'task' ? 'Décrire la tâche…' : 'Écrire une note…';
  element('new-note').setAttribute('aria-label', state.draftType === 'task' ? 'Nouvelle tâche' : 'Nouvelle note');
  draft.title = state.draftType === 'code'
    ? `${languageNames[state.draftLanguage]} · ${importanceNames[state.draftImportance]} · Clic droit pour modifier`
    : `${importanceNames[state.draftImportance]} · Clic droit pour modifier`;
}

function createCard(note) {
  const card = textNode('article', `note-card priority-${note.importance}`);
  card.dataset.noteId = note.id;
  const meta = textNode('div', 'note-meta');
  meta.append(textNode('span', '', timeFormatter.format(new Date(note.createdAt))));
  if (note.type === 'code') meta.append(textNode('span', '', languageNames[note.language] || note.language));
  if (note.importance !== 'normal') meta.append(textNode('span', '', importanceNames[note.importance]));
  card.append(meta);
  const content = textNode('div', note.type === 'code' ? 'code-view' : 'note-content');
  if (note.type === 'code') {
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.innerHTML = highlightCode(note.content, note.language);
    pre.append(code);
    content.append(pre);
  } else {
    content.textContent = note.content;
  }
  if (note.type === 'task') {
    card.classList.add('task-card');
    card.classList.toggle('is-completed', note.completed);
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'task-checkbox';
    checkbox.checked = note.completed;
    checkbox.setAttribute('aria-label', `Tâche : ${note.content}`);
    checkbox.addEventListener('change', () => {
      note.completed = checkbox.checked;
      note.updatedAt = new Date().toISOString();
      card.classList.toggle('is-completed', note.completed);
      setDirty();
    });
    const row = textNode('div', 'task-row');
    row.append(checkbox, content);
    card.append(row);
  } else card.append(content);
  card.addEventListener('dblclick', event => {
    if (!event.target.closest('input')) startEditing(note.id);
  });
  card.addEventListener('contextmenu', event => { event.preventDefault(); showNoteMenu(event, note.id); });
  return card;
}

function render() {
  const groups = groupNotes(state.notes, { order: 'asc' });
  const fragment = document.createDocumentFragment();
  // The current day is visible even before its first note is created.
  if (!groups.has(localDateKey())) groups.set(localDateKey(), []);
  const orderedGroups = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  for (const [date, notes] of orderedGroups) {
    const section = textNode('section', 'day-group');
    const header = textNode('div', 'day-header');
    header.append(textNode('span', '', dateFormatter.format(new Date(`${date}T12:00:00`))));
    if (date === localDateKey()) header.append(textNode('span', 'today-chip', "Aujourd'hui"));
    section.append(header);
    for (const note of notes) section.append(createCard(note));
    fragment.append(section);
  }
  element('notes-list').replaceChildren(fragment);
}

function addNote() {
  if (state.correcting) return;
  const field = element('new-note');
  if (!field.value.trim()) return;
  if (state.draftType === 'text') {
    const phrase = correctionCommandContent(field.value);
    if (phrase !== null) { void transformDraft('correction', phrase); return; }
    const translation = translationCommandContent(field.value);
    if (translation !== null) { void transformDraft('translation', translation.phrase, translation.language); return; }
  }
  try {
    const note = createNote({
      content: field.value, type: state.draftType,
      language: state.draftLanguage, importance: state.draftImportance,
      completed: element('draft-completed').checked
    });
    state.notes.push(note);
    setDirty();
    resetDraft();
    render();
    field.focus();
    field.scrollIntoView({ block: 'nearest' });
  } catch (error) {
    showToast(error.message, true);
  }
}

async function transformDraft(action, phrase, language) {
  if (!phrase || (action === 'translation' && !language)) {
    showToast(action === 'translation' ? 'Utilisez /traduit:anglais votre phrase ou /translate:en your sentence.' : 'Écrivez une phrase après /corrige ou /correct.', true);
    return;
  }
  if (!aiSettings.model) { showSettings(); showToast('Configurez l’API et le modèle pour utiliser l’IA.', true); return; }
  const field = element('new-note');
  const importance = state.draftImportance;
  state.correcting = true;
  field.readOnly = true;
  element('notes-list').inert = true;
  element('draft').setAttribute('aria-busy', 'true');
  element('correction-status').hidden = false;
  element('ai-progress-label').textContent = action === 'translation' ? 'Traduction en cours…' : 'Correction en cours…';
  correctionController = new AbortController();
  const timer = setTimeout(() => correctionController?.abort(), 30000);
  try {
    const options = { signal: correctionController.signal };
    const content = action === 'translation'
      ? await requestTranslation(phrase, language, aiSettings, apiKey, options)
      : formatCorrection(await requestCorrection(phrase, aiSettings, apiKey, options));
    if (correctionController.signal.aborted) return;
    state.notes.push(createNote({ content, importance }));
    setDirty(); resetDraft(); render();
  } catch (error) {
    showToast(error.message, true);
  } finally {
    clearTimeout(timer);
    correctionController = null;
    state.correcting = false;
    field.readOnly = false;
    element('notes-list').inert = false;
    element('draft').removeAttribute('aria-busy');
    element('correction-status').hidden = true;
    field.focus();
    field.scrollIntoView({ block: 'nearest' });
  }
}

function showSettings() {
  if (state.correcting) { showToast('Annulez ou attendez la demande IA en cours.'); return; }
  element('ai-url').value = aiSettings.url;
  element('ai-key').value = apiKey;
  element('ai-model').value = aiSettings.model;
  element('ai-format').value = aiSettings.format;
  element('settings-error').hidden = true;
  element('ai-context-preview').textContent = `Correction (/corrige, /correct)\n${AI_CONTEXT}\n\nTraduction (/traduit:langue, /translate:language)\n${TRANSLATION_CONTEXT}`;
  element('ai-schema-preview').textContent = `Contrat de correction\n${JSON.stringify(CORRECTION_SCHEMA, null, 2)}\n\nContrat de traduction\n${JSON.stringify(TRANSLATION_SCHEMA, null, 2)}`;
  element('notes-page').hidden = true;
  element('settings-page').hidden = false;
  element('ai-url').focus();
}

function hideSettings() {
  element('ai-key').value = '';
  element('settings-page').hidden = true;
  element('notes-page').hidden = false;
  element('new-note').focus();
}

function startEditing(id) {
  if (state.editingId) return;
  const note = state.notes.find(item => item.id === id);
  const card = [...document.querySelectorAll('.note-card')].find(item => item.dataset.noteId === id);
  if (!note || !card) return;
  state.editingId = id;
  const field = textNode('textarea', 'note-editor');
  field.value = note.content;
  field.setAttribute('aria-label', 'Modifier la note');
  card.replaceChildren(field);
  adjustHeight(field);
  field.focus();
  field.setSelectionRange(field.value.length, field.value.length);
  let completed = false;
  const finish = save => {
    if (completed) return;
    completed = true;
    state.editingId = null;
    if (save && field.value.trim() && field.value !== note.content) {
      note.content = field.value.trimEnd();
      note.updatedAt = new Date().toISOString();
      setDirty();
    } else if (save && !field.value.trim()) showToast('Une note ne peut pas être vide.', true);
    render();
  };
  field.addEventListener('input', () => adjustHeight(field));
  field.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); finish(false); }
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); finish(true); }
  });
  field.addEventListener('blur', () => finish(true));
}

function updateNote(id, changes) {
  const note = state.notes.find(item => item.id === id);
  if (!note) return;
  Object.assign(note, changes, { updatedAt: new Date().toISOString() });
  if (note.type !== 'task') delete note.completed;
  setDirty(); render();
}

function deleteNote(id) {
  if (!window.confirm('Supprimer cette note ?')) return;
  state.notes = state.notes.filter(note => note.id !== id);
  setDirty(); render();
}

function hideMenu() {
  element('context-menu').hidden = true;
  element('document-menu-button').setAttribute('aria-expanded', 'false');
  element('window-menu-button').setAttribute('aria-expanded', 'false');
  menuContext = null;
}

function menuItem(label, callback, { selected = false, danger = false } = {}) {
  const button = textNode('button', `menu-item${danger ? ' danger' : ''}`, label);
  button.type = 'button';
  button.setAttribute('role', 'menuitem');
  if (selected) button.setAttribute('aria-checked', 'true');
  button.addEventListener('click', () => { hideMenu(); callback(); });
  return button;
}

function menuLabel(text) { return textNode('div', 'menu-label', text); }
function menuDivider() { return textNode('div', 'menu-divider'); }

function openMenu(event, items) {
  hideMenu();
  const menu = element('context-menu');
  menu.replaceChildren(...items);
  menu.hidden = false;
  if (event.currentTarget?.id === 'document-menu-button' || event.currentTarget?.id === 'window-menu-button') {
    event.currentTarget.setAttribute('aria-expanded', 'true');
  }
  // Keep the entire menu visible even near the window edges.
  const width = menu.offsetWidth;
  const height = menu.offsetHeight;
  menu.style.left = `${Math.max(4, Math.min(event.clientX, window.innerWidth - width - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(event.clientY, window.innerHeight - height - 4))}px`;
  menuContext = true;
}

function importanceMenu(current, update) {
  return [menuLabel('Importance'), ...Object.entries(importanceNames).map(([key, label]) =>
    menuItem(label, () => update(key), { selected: current === key }))];
}

function languageMenu(current, update) {
  return [menuLabel('Langage'), ...LANGUAGES.map(key =>
    menuItem(languageNames[key], () => update(key), { selected: current === key }))];
}

function showNoteMenu(event, id) {
  const note = state.notes.find(item => item.id === id);
  if (!note) return;
  openMenu(event, [
    menuItem('Modifier', () => startEditing(id)),
    menuItem('Copier le texte', () => copyText(note.content)),
    menuDivider(),
    ...importanceMenu(note.importance, importance => updateNote(id, { importance })),
    menuDivider(),
    menuLabel('Type'),
    menuItem('Texte', () => updateNote(id, { type: 'text', language: 'plain' }), { selected: note.type === 'text' }),
    menuItem('Tâche', () => updateNote(id, { type: 'task', language: 'plain', completed: note.completed ?? false }), { selected: note.type === 'task' }),
    menuItem('Code / commande', () => updateNote(id, { type: 'code', language: note.language === 'plain' ? 'bash' : note.language }), { selected: note.type === 'code' }),
    ...(note.type === 'code' ? [menuDivider(), ...languageMenu(note.language, language => updateNote(id, { language }))] : []),
    menuDivider(),
    menuItem('Supprimer', () => deleteNote(id), { danger: true })
  ]);
}

function showDraftMenu(event) {
  openMenu(event, [
    menuLabel('Nouvelle note'),
    ...importanceMenu(state.draftImportance, importance => { state.draftImportance = importance; updateDraftAppearance(); element('new-note').focus(); }),
    menuDivider(),
    menuLabel('Type'),
    menuItem('Texte', () => { state.draftType = 'text'; updateDraftAppearance(); element('new-note').focus(); }, { selected: state.draftType === 'text' }),
    menuItem('Tâche', () => { state.draftType = 'task'; updateDraftAppearance(); element('new-note').focus(); }, { selected: state.draftType === 'task' }),
    menuItem('Code / commande', () => { state.draftType = 'code'; updateDraftAppearance(); element('new-note').focus(); }, { selected: state.draftType === 'code' }),
    ...(state.draftType === 'code' ? [menuDivider(), ...languageMenu(state.draftLanguage, language => { state.draftLanguage = language; updateDraftAppearance(); element('new-note').focus(); })] : [])
  ]);
}

function showDocumentMenu(event) {
  openMenu(event, [
    menuLabel(state.fileName || 'Carnet non enregistré'),
    menuItem('Ouvrir un fichier…', openNotes),
    menuItem('Enregistrer', () => saveNotes()),
    menuItem('Enregistrer sous…', () => saveNotes(true)),
    menuDivider(),
    menuItem('Paramètres', showSettings),
    menuDivider(),
    menuItem('Nouvelle note', () => element('new-note').focus())
  ]);
}

function showWindowMenu(event) {
  openMenu(event, [
    menuLabel('Fenêtre'),
    menuItem('Réduire', () => changeWindow('minimize')),
    menuItem('Agrandir / Restaurer', () => changeWindow('toggleMaximize')),
    menuDivider(),
    menuItem('Fermer', requestClose, { danger: true })
  ]);
}

async function changeWindow(action) {
  if (!storage.native) {
    showToast('Commandes disponibles dans l’application desktop.', true);
    return;
  }
  try {
    const api = window.Neutralino.window;
    if (action === 'minimize') await api.minimize();
    else if (await api.isMaximized()) await api.unmaximize();
    else await api.maximize();
    await syncWindowAppearance();
  } catch (error) { showToast(`Action impossible : ${error.message}`, true); }
}

async function requestClose() {
  if (!(await askDiscard())) return;
  if (storage.native) await window.Neutralino.app.exit();
  else window.close();
}

async function enableWindowDragging() {
  if (!storage.native) return;
  try {
    await window.Neutralino.window.setDraggableRegion('titlebar', {
      exclude: ['document-menu-button', 'window-menu-button']
    });
  } catch (error) {
    console.warn('Déplacement natif indisponible :', error);
    showToast('La barre de déplacement est indisponible.', true);
  }
}


const MIN_WINDOW_WIDTH = 440;
const MIN_WINDOW_HEIGHT = 310;

async function syncWindowAppearance() {
  if (!storage.native) return;
  try {
    document.body.classList.toggle('is-maximized', await window.Neutralino.window.isMaximized());
  } catch (error) { console.warn('État de fenêtre indisponible :', error); }
}

function enableWindowResizing() {
  if (!storage.native) return;
  for (const handle of document.querySelectorAll('[data-resize]')) {
    handle.addEventListener('pointerdown', event => startWindowResize(event, handle));
  }
}

async function startWindowResize(event, handle) {
  if (event.button !== 0 || document.body.classList.contains('is-maximized')) return;
  event.preventDefault();
  try {
    const api = window.Neutralino.window;
    const start = await api.getSize();
    const originX = event.screenX;
    const originY = event.screenY;
    const direction = handle.dataset.resize;
    const pointerId = event.pointerId;
    let active = true;
    let pendingSize = null;
    let applying = false;

    // Coalesce pointer events: the native bridge cannot process every mouse move.
    async function applyPendingSize() {
      if (applying) return;
      applying = true;
      try {
        while (pendingSize) {
          const size = pendingSize;
          pendingSize = null;
          await api.setSize(size);
          // setSize restores native frame styles on Windows and macOS.
          await api.setBorderless(true);
        }
      } catch (error) {
        console.warn('Redimensionnement natif indisponible :', error);
        showToast('Redimensionnement impossible.', true);
        stop();
      } finally { applying = false; }
    }

    function move(pointerEvent) {
      if (!active || pointerEvent.pointerId !== pointerId) return;
      const width = Math.max(start.minWidth || MIN_WINDOW_WIDTH, start.width + (pointerEvent.screenX - originX));
      const height = Math.max(start.minHeight || MIN_WINDOW_HEIGHT, start.height + (pointerEvent.screenY - originY));
      pendingSize = {
        width: direction === 'bottom' ? start.width : Math.round(width),
        height: direction === 'right' ? start.height : Math.round(height)
      };
      void applyPendingSize();
    }

    function stop() {
      if (!active) return;
      active = false;
      document.body.classList.remove('is-resizing');
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', stop);
      handle.removeEventListener('pointercancel', stop);
      handle.removeEventListener('lostpointercapture', stop);
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
    }

    document.body.classList.add('is-resizing');
    handle.setPointerCapture(pointerId);
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
    handle.addEventListener('lostpointercapture', stop);
  } catch (error) { showToast(`Redimensionnement impossible : ${error.message}`, true); }
}

function showPageMenu(event) {
  openMenu(event, [
    menuItem('Ouvrir un fichier…', openNotes),
    menuItem('Enregistrer', () => saveNotes()),
    menuItem('Enregistrer sous…', () => saveNotes(true)),
    menuDivider(),
    menuItem('Aller à la nouvelle note', () => element('new-note').focus()),
    menuItem('Rechercher dans la page', () => showToast('Utilisez Ctrl + F pour la recherche du navigateur.'))
  ]);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); showToast('Texte copié.'); }
  catch { showToast('Copie impossible dans cet environnement.', true); }
}

async function askDiscard() {
  if (state.correcting) { showToast('Annulez ou attendez la demande IA en cours.'); return false; }
  if (!state.dirty) return true;
  const dialog = element('confirm-dialog');
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
    dialog.showModal();
  });
}

async function openNotes() {
  if (state.busy || !(await askDiscard())) return;
  state.busy = true;
  try {
    const selected = await storage.open();
    if (!selected) return;
    if (selected.error) throw selected.error;
    const parsed = validateDocument(JSON.parse(selected.text));
    state.notes = parsed.notes;
    storage.commit(selected);
    state.fileName = selected.name;
    resetDraft(); setDirty(false); render();
    showToast(`${state.notes.length} note(s) chargée(s).`);
  } catch (error) { showToast(`Ouverture impossible : ${error.message}`, true); }
  finally { state.busy = false; }
}

async function saveNotes(saveAs = false) {
  if (state.busy) return;
  state.busy = true;
  try {
    const saved = await storage.save(serializeDocument(state.notes), { saveAs });
    if (!saved) return;
    storage.commit(saved); state.fileName = saved.name;
    setDirty(false); showToast('Carnet enregistré.');
  } catch (error) { showToast(`Enregistrement impossible : ${error.message}`, true); }
  finally { state.busy = false; }
}

function wireEvents() {
  element('settings-back').addEventListener('click', hideSettings);
  element('cancel-correction').addEventListener('click', () => correctionController?.abort());
  element('ai-url').addEventListener('input', () => {
    // Never reuse a provider key after changing its destination URL.
    if (element('ai-url').value.trim() !== aiSettings.url) element('ai-key').value = '';
  });
  element('ai-settings-form').addEventListener('submit', event => {
    event.preventDefault();
    try {
      aiSettings = saveAISettings(window.localStorage, {
        url: element('ai-url').value, model: element('ai-model').value, format: element('ai-format').value
      });
      apiKey = element('ai-key').value.trim();
      hideSettings();
      showToast('Paramètres enregistrés. Clé conservée pour cette session.');
    } catch (error) {
      element('settings-error').textContent = error.message;
      element('settings-error').hidden = false;
    }
  });
  element('document-menu-button').addEventListener('click', event => {
    if (menuContext) { hideMenu(); return; }
    showDocumentMenu(event);
  });
  element('window-menu-button').addEventListener('click', event => {
    if (menuContext) { hideMenu(); return; }
    showWindowMenu(event);
  });
  const draftField = element('new-note');
  const detectTaskCommand = () => {
    if (state.draftType !== 'text') return;
    const content = taskCommandContent(draftField.value);
    if (content === null) return;
    state.draftType = 'task';
    element('draft-completed').checked = false;
    draftField.value = content;
    updateDraftAppearance();
  };
  draftField.addEventListener('input', event => {
    if (!event.isComposing) detectTaskCommand();
    adjustHeight(draftField);
  });
  draftField.addEventListener('compositionend', () => { detectTaskCommand(); adjustHeight(draftField); });
  draftField.addEventListener('keydown', event => {
    if (event.key === 'Escape' && state.correcting) { correctionController?.abort(); return; }
    if (event.key === 'Escape' && state.draftType === 'task') {
      state.draftType = 'text';
      element('draft-completed').checked = false;
      updateDraftAppearance();
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault(); addNote();
    }
  });
  element('draft').addEventListener('contextmenu', event => { event.preventDefault(); showDraftMenu(event); });
  document.addEventListener('contextmenu', event => {
    if (event.defaultPrevented) return;
    if (event.target.closest('textarea, input')) return; // Preserve native selection menus in editors.
    event.preventDefault(); showPageMenu(event);
  });
  document.addEventListener('pointerdown', event => {
    if (menuContext && !element('context-menu').contains(event.target)) hideMenu();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') hideMenu();
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (!element('settings-page').hidden && (key === 's' || key === 'o')) {
      event.preventDefault();
      if (key === 's') element('ai-settings-form').requestSubmit();
      return;
    }
    if (key === 's') { event.preventDefault(); saveNotes(event.shiftKey); }
    if (key === 'o') { event.preventDefault(); openNotes(); }
  });
  window.addEventListener('beforeunload', event => {
    if (state.dirty || state.correcting) { event.preventDefault(); event.returnValue = ''; }
  });
  if (storage.native) {
    window.Neutralino.events.on('windowClose', async () => {
      await requestClose();
    });
  }
}

await storage.initialize();
wireEvents();
await enableWindowDragging();
enableWindowResizing();
await syncWindowAppearance();
window.addEventListener('resize', () => { void syncWindowAppearance(); });
render();
updateDraftAppearance();
setDirty(false);
element('new-note').focus();
