import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { createNote } from '../resources/js/notes.js';
import { record, revise, monthlyFiles } from '../src/core/notebook.js';
import { openDatabase, NotebookStorage } from '../src/core/storage.js';
import { SyncService } from '../src/services/sync.js';
import { Identity, IdentityError } from '../src/services/identity.js';

async function fixture() {
  const db = await openDatabase(new IDBFactory()); const storage = new NotebookStorage(db);
  const note = record(createNote({ content: 'Initial' })); const name = monthlyFiles([note])[0];
  await storage.update('google:a', state => ({ ...state, records: [note] }));
  let document = { version: 0, data: { version: 3, notes: [] } };
  const api = {
    session: async () => ({ authenticated: true, user: { id: 'a' }, driveConnected: true }),
    files: async () => [name], read: async () => structuredClone(document),
    write: async (file, version, records) => {
      assert.equal(file, name); assert.equal(version, document.version);
      document = { version: version + 1, data: { version: 3, notes: structuredClone(records) } };
      return structuredClone(document);
    }
  };
  return { db, storage, note, name, api, sync: new SyncService(storage, api), remote: () => document };
}

test('sync writes monthly versioned documents and acknowledges durable state', async () => {
  const f = await fixture(); await f.sync.run('google:a');
  assert.equal(f.remote().version, 1);
  assert.equal((await f.storage.read('google:a')).bases[f.name].version, 1);
  await f.sync.run('google:a'); assert.equal(f.remote().version, 1); f.db.close();
});

test('concurrent remote and local edits preserve both, including after reload', async () => {
  const f = await fixture(); await f.sync.run('google:a');
  f.remote().data.notes = [revise(f.note, { content: 'Remote' })]; f.remote().version++;
  await f.storage.update('google:a', state => ({ ...state, records: [revise(f.note, { content: 'Local' })] }));
  await f.sync.run('google:a');
  assert.deepEqual(new Set(f.remote().data.notes.map(note => note.content)), new Set(['Local', 'Remote']));
  await f.sync.run('google:a'); assert.equal(f.remote().data.notes.length, 2); f.db.close();
});

test('an edit during upload remains pending for the next sync', async () => {
  const f = await fixture(); const write = f.api.write;
  f.api.write = async (...args) => {
    await f.storage.update('google:a', state => ({ ...state, records: [revise(f.note, { content: 'Typed during upload' })] }));
    return write(...args);
  };
  await f.sync.run('google:a');
  assert.equal((await f.storage.read('google:a')).records[0].content, 'Typed during upload');
  assert.equal(f.remote().data.notes[0].content, 'Initial');
  f.api.write = write; await f.sync.run('google:a');
  assert.equal(f.remote().data.notes[0].content, 'Typed during upload'); f.db.close();
});

test('lost upload response can be retried without losing or duplicating notes', async () => {
  const f = await fixture(); const write = f.api.write;
  f.api.write = async (...args) => { await write(...args); throw new Error('Network lost'); };
  await assert.rejects(f.sync.run('google:a'));
  assert.equal((await f.storage.read('google:a')).records.length, 1);
  f.api.write = write; await f.sync.run('google:a');
  assert.equal(f.remote().data.notes.length, 1); f.db.close();
});

test('409 is re-read and retried; expired or different accounts cannot upload', async () => {
  const f = await fixture(); const write = f.api.write; let attempts = 0;
  f.api.write = (...args) => { if (!attempts++) throw new IdentityError(409, 'SYNC_CONFLICT'); return write(...args); };
  await f.sync.run('google:a'); assert.equal(attempts, 2);
  f.api.session = async () => ({ authenticated: true, user: { id: 'b' }, driveConnected: true });
  await assert.rejects(f.sync.run('google:a')); assert.equal(attempts, 2); f.db.close();
});

test('transport includes cookies, version, JSON and rejects oversize uploads before sending', async () => {
  let request;
  const identity = new Identity('https://auth.example.test', async (url, options) => {
    request = { url, options }; return { ok: true, json: async () => ({ version: 2 }) };
  });
  await identity.write('notes-2026-12.json', 1, []);
  assert.equal(request.options.credentials, 'include'); assert.equal(request.options.cache, 'no-store');
  assert.deepEqual(JSON.parse(request.options.body), { version: 1, data: { version: 3, notes: [] } });
  assert.throws(() => identity.write('notes-2026-12.json', 2, [{ content: 'x'.repeat(1000001) }]));
});

test('a session change during a read never contaminates another local notebook', async () => {
  const f = await fixture();
  f.api.read = async () => {
    f.api.session = async () => ({ authenticated: true, user: { id: 'b' }, driveConnected: true });
    return { version: 1, data: { version: 3, notes: [revise(f.note, { content: 'Other account' })] } };
  };
  f.api.write = () => assert.fail('Must not write');
  await assert.rejects(f.sync.run('google:a'), /Session modifiée/);
  assert.deepEqual((await f.storage.read('google:a')).records, [f.note]);
  assert.deepEqual((await f.storage.read('google:a')).bases, {});
  f.db.close();
});

test('one oversized month does not block later months and is still pending', async () => {
  const f = await fixture();
  const old = record(createNote({ content: 'Oversized' }, new Date('2020-01-01T12:00:00Z')));
  const oldName = monthlyFiles([old])[0];
  await f.storage.update('google:a', state => ({ ...state, records: [old, f.note] }));
  const read = f.api.read; const write = f.api.write;
  f.api.read = name => name === oldName ? { version: 0, data: { version: 3, notes: [] } } : read(name);
  f.api.write = (name, ...args) => {
    if (name === oldName) throw new IdentityError(413, 'PAYLOAD_TOO_LARGE');
    return write(name, ...args);
  };
  await assert.rejects(f.sync.run('google:a'), error => error instanceof AggregateError && error.message.includes(oldName));
  const local = await f.storage.read('google:a');
  assert.equal(local.records.length, 2);
  assert.equal(local.bases[oldName], undefined);
  assert.equal(local.bases[f.name].version, 1);
  f.db.close();
});

test('dirty-only synchronization skips already acknowledged months and remote listing', async () => {
  const f = await fixture();
  await f.sync.run('google:a');
  const read = f.api.read;
  let reads = 0;
  f.api.read = (...args) => { reads++; return read(...args); };
  f.api.files = () => assert.fail('Dirty sync should not request the remote inventory');
  await f.sync.run('google:a', { dirtyOnly: true });
  assert.equal(reads, 0);
  await f.storage.update('google:a', state => ({ ...state, records: [revise(f.note, { content: 'New' })] }));
  await f.sync.run('google:a', { dirtyOnly: true });
  assert.equal(reads, 1);
  assert.equal(f.remote().data.notes[0].content, 'New');
  f.db.close();
});

test('ten years of synchronized history require only one monthly read after one edit', async () => {
  const f = await fixture();
  const notes = Array.from({ length: 120 }, (_, i) =>
    record(createNote({ content: 'History' }, new Date(Date.UTC(2010, i, 15)))));
  const names = monthlyFiles(notes);
  const documents = new Map(notes.map(note => [monthlyFiles([note])[0],
    { version: 1, data: { version: 3, notes: [note] } }]));
  const bases = Object.fromEntries([...documents].map(([name, value]) => [name,
    { version: value.version, records: value.data.notes }]));
  const changed = revise(notes[0], { content: 'Updated' });
  await f.storage.update('google:a', () => ({ records: [changed, ...notes.slice(1)], bases }));
  let reads = 0, writes = 0;
  f.api.files = async () => names;
  f.api.read = async name => { reads++; return structuredClone(documents.get(name)); };
  f.api.write = async (name, version, records) => {
    writes++;
    const next = { version: version + 1, data: { version: 3, notes: records } };
    documents.set(name, next);
    return structuredClone(next);
  };
  await f.sync.run('google:a', { dirtyOnly: true });
  assert.equal(reads, 1);
  assert.equal(writes, 1);
  reads = 0;
  await f.sync.run('google:a');
  assert.equal(reads, 120);
  assert.equal(writes, 1);
  f.db.close();
});

test('a session change during a write does not acknowledge the upload locally', async () => {
  const f = await fixture();
  const write = f.api.write;
  f.api.write = async (...args) => {
    const result = await write(...args);
    f.api.session = async () => ({ authenticated: true, user: { id: 'b' }, driveConnected: true });
    return result;
  };
  await assert.rejects(f.sync.run('google:a'), /Session modifiée/);
  const local = await f.storage.read('google:a');
  assert.deepEqual(local.records, [f.note]);
  assert.deepEqual(local.bases, {});
  f.db.close();
});

test('overlapping sync calls for different accounts cannot share the same promise', async () => {
  const f = await fixture();
  const running = f.sync.run('google:a');
  await assert.rejects(f.sync.run('google:b'), /Un autre carnet/);
  await running;
  f.db.close();
});
