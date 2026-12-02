import { validateDocument } from '../../resources/js/notes.js';

export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
export const emptyNotebook = () => ({ records: [], bases: {} });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function record(note) {
  return { ...validateDocument({ version: 2, notes: [note] }).notes[0], revision: crypto.randomUUID(), deleted: false };
}

export function revise(previous, changes) {
  return { ...record({ ...previous, ...changes, updatedAt: new Date().toISOString() }),
    deleted: changes.deleted ?? previous.deleted, ...(previous.conflictOf ? { conflictOf: previous.conflictOf } : {}) };
}

export function validateRecords(values) {
  if (!Array.isArray(values)) throw new Error('Liste de notes invalide.');
  const notes = validateDocument({ version: 2, notes: values }).notes;
  return notes.map((note, i) => {
    const source = values[i];
    if (typeof source.revision !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(source.revision) ||
        typeof source.deleted !== 'boolean' || (source.conflictOf !== undefined && typeof source.conflictOf !== 'string')) {
      throw new Error('Métadonnées de synchronisation invalides.');
    }
    return { ...note, revision: source.revision, deleted: source.deleted,
      ...(source.conflictOf ? { conflictOf: source.conflictOf } : {}) };
  });
}

export async function parseImport(text) {
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) throw new Error('Import limité à 20 Mio.');
  const value = JSON.parse(text);
  if (value?.version === 3) return validateRecords(value.notes);
  // Legacy files have no revision. Derive a stable one from normalized content
  // so importing the same historical version never creates another variant.
  return Promise.all(validateDocument(value).notes.map(async note => {
    const bytes = new TextEncoder().encode(JSON.stringify(note));
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    const revision = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    return { ...note, revision, deleted: false };
  }));
}

export function exportNotebook(records) {
  return JSON.stringify({ version: 3, notes: validateRecords(records) }, null, 2);
}

export function monthOf(note) {
  return new Date(note.createdAt).toISOString().slice(0, 7);
}

export function fileOf(note) {
  return `notes-${monthOf(note)}.json`;
}

export function recordsByFile(records) {
  const files = new Map();
  for (const note of records) {
    const name = fileOf(note);
    if (!files.has(name)) files.set(name, []);
    files.get(name).push(note);
  }
  return files;
}

export function monthlyFiles(records) {
  return [...recordsByFile(records).keys()].sort();
}

export function recordsEqual(left, right) {
  if (left.length !== right.length) return false;
  const byId = new Map(right.map(note => [note.id, note]));
  return left.every(note => same(note, byId.get(note.id)));
}

export function dirtyFiles({ records, bases }) {
  return [...recordsByFile(records)].filter(([name, notes]) =>
    !recordsEqual(notes, bases[name]?.records ?? [])).map(([name]) => name);
}

export function recordsForFile(records, name) {
  return records.filter(note => name === fileOf(note));
}

export function validateRemote(data, name) {
  if (data?.version !== 3) throw new Error('Format distant inconnu : aucune donnée remplacée.');
  const records = validateRecords(data.notes);
  if (recordsForFile(records, name).length !== records.length) throw new Error('Mois distant incohérent.');
  return records;
}

// Three-way comparison uses the last acknowledged content, never wall-clock ordering.
// Concurrent variants receive stable IDs so retries do not duplicate conflicts.
export function mergeRecords(base, local, remote) {
  const maps = [base, local, remote].map(values => new Map(values.map(note => [note.id, note])));
  const result = new Map();
  const conflicts = [];
  for (const id of new Set([...maps[1].keys(), ...maps[2].keys()])) {
    const [before, ours, theirs] = maps.map(map => map.get(id));
    if (!ours) { result.set(id, theirs); continue; }
    if (!theirs || same(ours, theirs) || same(before, theirs)) { result.set(id, ours); continue; }
    if (same(before, ours)) { result.set(id, theirs); continue; }
    result.set(id, ours.deleted ? ours : theirs);
    // Keep an edited version visible even when the other device deleted the note.
    const variant = ours.deleted ? theirs : ours;
    const copy = { ...variant, id: `${id}~${variant.revision}`, deleted: false, conflictOf: id };
    if (!ours.deleted || !theirs.deleted) conflicts.push(copy);
  }
  for (const copy of conflicts) if (!result.has(copy.id)) result.set(copy.id, copy);
  return [...result.values()];
}

function importContent(note) {
  const { id, ...content } = validateDocument({ version: 2, notes: [note] }).notes[0];
  return JSON.stringify({ ...content, deleted: note.deleted });
}

export function importRecords(existing, incoming) {
  const result = new Map(existing.map(note => [note.id, note]));
  const variants = new Map();
  for (const note of existing) {
    if (!note.conflictOf) continue;
    if (!variants.has(note.conflictOf)) variants.set(note.conflictOf, []);
    variants.get(note.conflictOf).push(note);
  }
  for (const note of incoming) {
    const current = result.get(note.id);
    if (!current) {
      result.set(note.id, note);
      continue;
    }
    const content = importContent(note);
    if (importContent(current) === content ||
        variants.get(note.id)?.some(variant => importContent(variant) === content)) continue;
    const copy = { ...note, id: `${note.id}~${note.revision}`, conflictOf: note.id };
    const previous = result.get(copy.id);
    // A prior import may have been edited or deleted. Never restore it over
    // user changes. A collision with an unrelated ID is an invalid import.
    if (previous) {
      if (previous.conflictOf !== note.id) throw new Error('Identifiant de variante en conflit.');
      continue;
    }
    result.set(copy.id, copy);
    if (!variants.has(note.id)) variants.set(note.id, []);
    variants.get(note.id).push(copy);
  }
  return [...result.values()];
}
