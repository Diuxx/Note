import test from 'node:test';
import assert from 'node:assert/strict';
import { createNote, groupNotes, serializeDocument, validateDocument, taskCommandContent } from '../resources/js/notes.js';
import { highlightCode } from '../resources/js/highlight.js';

test('createNote uses ISO dates, keeps multiline content and validates text', () => {
  const note = createNote({ content: 'hello\nworld' }, new Date('2026-11-03T10:00:00Z'));
  assert.equal(note.content, 'hello\nworld');
  assert.equal(note.createdAt, '2026-11-03T10:00:00.000Z');
  assert.throws(() => createNote({ content: '   ' }));
});
test('serialization round-trips and keeps valid notes', () => {
  const note = createNote({ content: 'git status', type: 'code', language: 'bash', importance: 'important' });
  const result = validateDocument(JSON.parse(serializeDocument([note])));
  assert.deepEqual(result.notes[0], note);
});
test('invalid files and duplicated identifiers are rejected', () => {
  assert.throws(() => validateDocument({ version: 3, notes: [] }));
  const note = createNote({ content: 'x' });
  assert.throws(() => validateDocument({ version: 1, notes: [note, note] }));
});
test('groups sorted notes by local creation day and filters', () => {
  const first = createNote({ content: 'alpha' }, new Date('2026-11-02T10:00:00Z'));
  const second = createNote({ content: 'beta' }, new Date('2026-11-03T10:00:00Z'));
  const groups = groupNotes([first, second]);
  assert.equal([...groups.values()][0][0].id, second.id);
  assert.equal([...groupNotes([first, second], { search: 'beta' }).values()].flat().length, 1);
});
test('code preview escapes user HTML before highlighting', () => {
  const content = '<img src=x onerror=alert(1)>\nconst x = "hello";';
  const html = highlightCode(content, 'javascript');
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;img'));
  assert.ok(html.includes('token-keyword'));
});

test('task command consumes only the exact command at the start of a text draft', () => {
  assert.equal(taskCommandContent('/tache'), '');
  assert.equal(taskCommandContent('/task'), '');
  assert.equal(taskCommandContent('/task Acheter du pain'), 'Acheter du pain');
  assert.equal(taskCommandContent('/tache Acheter du pain\npour demain'), 'Acheter du pain\npour demain');
  for (const content of ['/taches', 'texte /tache', '/tache.js', '/tasks', 'texte /task', '/task.js']) {
    assert.equal(taskCommandContent(content), null);
  }
});

test('tasks start unchecked and preserve both states through JSON export and import', () => {
  const note = createNote({ content: 'À faire', type: 'task', language: 'bash' });
  assert.equal(note.completed, false);
  assert.equal(note.language, 'plain');
  for (const completed of [true, false]) {
    note.completed = completed;
    const document = JSON.parse(serializeDocument([note]));
    assert.equal(document.version, 2);
    assert.deepEqual(validateDocument(document).notes[0], note);
  }
});

test('version 1 notebooks migrate without changing their notes', () => {
  const notes = [createNote({ content: 'Ancienne note' }), createNote({ content: 'git status', type: 'code', language: 'bash' })];
  const imported = validateDocument({ version: 1, notes });
  assert.equal(imported.version, 2);
  assert.deepEqual(imported.notes, notes);
  assert.deepEqual(validateDocument(JSON.parse(serializeDocument(imported.notes))), imported);
});

test('task imports require a boolean completed state and the version 2 schema', () => {
  const note = createNote({ content: 'À faire', type: 'task' });
  for (const completed of [undefined, null, 'false', 0, 1]) {
    assert.throws(() => validateDocument({ version: 2, notes: [{ ...note, completed }] }));
  }
  assert.throws(() => validateDocument({ version: 1, notes: [note] }));
});
