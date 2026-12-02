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

export function parseImport(text) {
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) throw new Error('Import limité à 20 Mio.');
  const value = JSON.parse(text);
  if (value?.version === 3) return validateRecords(value.notes);
  return validateDocument(value).notes.map(record);
}

export function exportNotebook(records) {
  return JSON.stringify({ version: 3, notes: validateRecords(records) }, null, 2);
}

export function monthOf(note) {
  return new Date(note.createdAt).toISOString().slice(0, 7);
}

export function monthlyFiles(records) {
  return [...new Set(records.map(note => `notes-${monthOf(note)}.json`))].sort();
}

export function recordsForFile(records, name) {
  return records.filter(note => name === `notes-${monthOf(note)}.json`);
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

export function importRecords(existing, incoming) {
  const result = new Map(existing.map(note => [note.id, note]));
  for (const note of incoming) {
    const current = result.get(note.id);
    const content = value => JSON.stringify(validateDocument({ version: 2, notes: [value] }).notes[0]);
    if (!current) result.set(note.id, note);
    else if (content(current) !== content(note) || current.deleted !== note.deleted) {
      const copy = { ...note, id: `${note.id}~${note.revision}`, conflictOf: note.id };
      result.set(copy.id, copy);
    }
  }
  return [...result.values()];
}
