import test from 'node:test';
import assert from 'node:assert/strict';
import { createNote, groupNotes, serializeDocument, validateDocument } from '../resources/js/notes.js';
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
  assert.throws(() => validateDocument({ version: 2, notes: [] }));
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
