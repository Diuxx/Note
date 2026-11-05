export const IMPORTANCES = Object.freeze(['normal', 'info', 'important', 'critical']);
export const TYPES = Object.freeze(['text', 'code', 'task']);
export const LANGUAGES = Object.freeze(['bash', 'powershell', 'javascript', 'typescript', 'json', 'sql', 'python', 'html', 'css', 'plain']);

export function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function taskCommandContent(value) {
  const match = /^\/(?:tache|task)(?:\s+([\s\S]*))?$/.exec(value);
  return match ? (match[1] ?? '') : null;
}

export function createNote({ content, type = 'text', language = 'plain', importance = 'normal', completed = false }, now = new Date()) {
  if (!content || !content.trim()) throw new Error('Une note ne peut pas être vide.');
  return {
    id: crypto.randomUUID(),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    type,
    language: type === 'code' ? language : 'plain',
    importance,
    content: content.trimEnd(),
    ...(type === 'task' ? { completed } : {})
  };
}

export function validateDocument(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![1, 2].includes(value.version) || !Array.isArray(value.notes)) {
    throw new Error('Format invalide : fichier JSON version 1 ou 2 avec un tableau "notes" attendu.');
  }
  if (value.notes.length > 100000) throw new Error('Ce fichier contient trop de notes.');
  const ids = new Set();
  const notes = value.notes.map((note, index) => {
    if (!note || typeof note !== 'object' || typeof note.id !== 'string' || !note.id ||
        typeof note.content !== 'string' || note.content.length > 1000000 ||
        !TYPES.includes(note.type) || !IMPORTANCES.includes(note.importance) ||
        typeof note.createdAt !== 'string' || !Number.isFinite(Date.parse(note.createdAt)) ||
        typeof note.updatedAt !== 'string' || !Number.isFinite(Date.parse(note.updatedAt))) {
      throw new Error(`Note invalide à l'index ${index}.`);
    }
    if (ids.has(note.id)) throw new Error(`Identifiant de note dupliqué : ${note.id}.`);
    ids.add(note.id);
    if (note.language !== undefined && !LANGUAGES.includes(note.language)) {
      throw new Error(`Langage invalide à l'index ${index}.`);
    }
    if (note.type === 'task' && (value.version !== 2 || typeof note.completed !== 'boolean')) {
      throw new Error(`État de tâche invalide à l'index ${index}.`);
    }
    return {
      id: note.id, createdAt: note.createdAt, updatedAt: note.updatedAt,
      type: note.type, language: note.type === 'code' ? (note.language ?? 'plain') : 'plain',
      importance: note.importance, content: note.content,
      ...(note.type === 'task' ? { completed: note.completed } : {})
    };
  });
  return { version: 2, notes };
}

export function serializeDocument(notes) {
  return JSON.stringify(validateDocument({ version: 2, notes }), null, 2) + '\n';
}

export function groupNotes(notes, { search = '', order = 'desc' } = {}) {
  const needle = search.trim().toLocaleLowerCase('fr');
  const filtered = notes.filter(note => `${note.content} ${note.language} ${note.importance}`.toLocaleLowerCase('fr').includes(needle));
  filtered.sort((a, b) => (Date.parse(a.createdAt) - Date.parse(b.createdAt)) * (order === 'asc' ? 1 : -1));
  const groups = new Map();
  for (const note of filtered) {
    const date = new Date(note.createdAt);
    const key = localDateKey(date);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(note);
  }
  return groups;
}
