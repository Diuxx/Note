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
