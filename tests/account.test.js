import test from 'node:test';
import assert from 'node:assert/strict';
import { accountAfterSession, savedAccount, rememberAccount } from '../src/ui/account.js';

const session = id => ({ authenticated: true, user: { id } });

test('refresh preserves the explicit anonymous selection despite an authenticated session', () => {
  assert.equal(accountAfterSession('anonymous', session('a')), 'anonymous');
  assert.equal(accountAfterSession('anonymous', session('a'), true), 'google:a');
  assert.equal(accountAfterSession('google:a', session('a')), 'google:a');
  assert.equal(accountAfterSession('google:a', session('b')), 'anonymous');
  assert.equal(accountAfterSession('google:a', { authenticated: false }), 'google:a');
});

test('selection survives reload independently from session', () => {
  const values = new Map();
  const storage = { localStorage: { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) } };
  assert.equal(savedAccount(storage), 'anonymous');
  rememberAccount(storage, 'google:a');
  assert.equal(savedAccount(storage), 'google:a');
  rememberAccount(storage, 'anonymous');
  assert.equal(savedAccount(storage), 'anonymous');
});
