import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { createNote } from '../resources/js/notes.js';
import { record, revise, parseImport, exportNotebook, importRecords, mergeRecords } from '../src/core/notebook.js';
import { openDatabase, NotebookStorage } from '../src/core/storage.js';
import { NotebookStore } from '../src/core/store.js';

const sample = () => record(createNote({ content: 'Original' }));

test('legacy v1/v2 migration retains IDs, dates, text and task state; v3 round trips tombstones', async () => {
  for (const version of [1, 2]) {
    const note = createNote({ content: '<script>danger</script>', type: version === 1 ? 'code' : 'task' });
    const [migrated] = await parseImport(JSON.stringify({ version, notes: [note] }));
    for (const key of Object.keys(note)) assert.deepEqual(migrated[key], note[key]);
    const deleted = revise(migrated, { deleted: true });
    assert.deepEqual(await parseImport(exportNotebook([deleted])), [deleted]);
  }
});

test('invalid imports are rejected before writes; import conflicts preserve both notes', async () => {
  await assert.rejects(() => parseImport('{'));
  await assert.rejects(() => parseImport('{"version":4,"notes":[]}'));
  const original = sample();
  await assert.rejects(() => parseImport(JSON.stringify({ version: 3, notes: [{ ...original, revision: null }] })));
  assert.equal(importRecords([original], [original]).length, 1);
  const edited = revise(original, { content: 'Imported' });
  const merged = importRecords([original], [edited]);
  assert.equal(merged.length, 2);
  assert.ok(merged.some(note => note.content === 'Original'));
});

test('three-way merge preserves concurrent edits independently of timestamps and is retry-stable', () => {
  const original = sample();
  const ours = revise(original, { content: 'Ours' });
  const theirs = revise(original, { content: 'Theirs' });
  const merged = mergeRecords([original], [ours], [theirs]);
  assert.deepEqual(new Set(merged.map(note => note.content)), new Set(['Ours', 'Theirs']));
  assert.equal(mergeRecords([original], merged, [theirs]).length, 2);
  assert.deepEqual(mergeRecords([original], [original], [theirs]), [theirs]);
});

test('edit/delete conflicts keep a visible recovery copy and a tombstone', () => {
  const original = sample();
  const deleted = revise(original, { deleted: true });
  const edited = revise(original, { content: 'Recovered' });
  for (const [ours, theirs] of [[deleted, edited], [edited, deleted]]) {
    const merged = mergeRecords([original], [ours], [theirs]);
    assert.ok(merged.some(note => !note.deleted && note.content === 'Recovered'));
    assert.ok(merged.some(note => note.deleted));
  }
});

test('IndexedDB persists offline across reopen, isolates accounts and serializes concurrent writers', async () => {
  const factory = new IDBFactory();
  const db = await openDatabase(factory);
  const storage = new NotebookStorage(db);
  const store = new NotebookStore(storage);
  await Promise.all([store.add(createNote({ content: 'A' })), store.add(createNote({ content: 'B' }))]);
  assert.equal((await storage.read('anonymous')).records.length, 2);
  assert.equal((await storage.read('google:other')).records.length, 0);
  await assert.rejects(storage.update('anonymous', () => { throw new Error('Rejected'); }));
  db.close();
  const reopened = await openDatabase(factory);
  assert.equal((await new NotebookStorage(reopened).read('anonymous')).records.length, 2);
  reopened.close();
});

test('stale editor writes are rejected and failed transactions preserve stored notes', async () => {
  const db = await openDatabase(new IDBFactory());
  const store = new NotebookStore(new NotebookStorage(db));
  await store.add(createNote({ content: 'A' }));
  const original = store.records[0];
  await store.edit(original.id, { content: 'B' }, original.revision);
  await assert.rejects(store.edit(original.id, { content: 'C' }, original.revision));
  assert.equal(store.records[0].content, 'B');
  db.close();
});

test('reimporting a v3 conflict preserves subsequent edits and deletions', async () => {
  const original = sample();
  const incoming = revise(original, { content: 'Imported' });
  const first = importRecords([original], [incoming]);
  const edited = revise(first[1], { content: 'My newer edit' });
  assert.deepEqual(importRecords([original, edited], [incoming]), [original, edited]);
  const deleted = revise(edited, { deleted: true });
  assert.deepEqual(importRecords([original, deleted], [incoming]), [original, deleted]);
});

test('legacy imports derive stable revisions and do not duplicate divergent variants', async () => {
  const original = sample();
  const source = JSON.stringify({ version: 2, notes: [{ ...original, content: 'Legacy' }] });
  const first = await parseImport(source);
  const second = await parseImport(source);
  assert.deepEqual(first, second);
  const merged = importRecords([original], first);
  assert.equal(merged.length, 2);
  assert.deepEqual(importRecords(merged, second), merged);
  const edited = revise(merged[1], { content: 'Edited legacy' });
  assert.deepEqual(importRecords([original, edited], second), [original, edited]);
});
