import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('service worker only intercepts listed same-origin GET assets, never APIs or authenticated requests', async () => {
  const handlers = {};
  const cached = [];
  let activated = false;
  const source = (await readFile(new URL('../src/sw.js', import.meta.url), 'utf8'))
    .replace('__VERSION__', 'test').replace('__ASSETS__', '["/", "/ui/app.js"]');
  const context = {
    URL, Set,
    self: { location: { origin: 'https://note.test' }, addEventListener: (name, fn) => { handlers[name] = fn; },
      skipWaiting: () => { activated = true; }, clients: { claim() {} } },
    caches: { open: async () => ({ addAll: urls => { cached.push(...urls); }, match: async path => path }) },
    fetch: () => { throw new Error('Unexpected network request'); }
  };
  vm.runInNewContext(source, context);
  let install; handlers.install({ waitUntil: promise => { install = promise; } }); await install;
  assert.deepEqual(cached, ['/', '/ui/app.js']); assert.equal(activated, false);
  for (const [url, method, authenticated] of [
    ['https://auth.test/api/session', 'GET', false], ['https://note.test/api/sync/note/files', 'GET', false],
    ['https://note.test/auth/google/start', 'GET', false], ['https://note.test/ui/app.js', 'POST', false],
    ['https://note.test/ui/app.js', 'GET', true]
  ]) {
    handlers.fetch({ request: { url, method, headers: { has: () => authenticated } }, respondWith: () => assert.fail('Unsafe interception') });
  }
  let response;
  handlers.fetch({ request: { url: 'https://note.test/?pwa=1', method: 'GET', headers: { has: () => false } }, respondWith: promise => { response = promise; } });
  assert.equal(await response, '/');
  handlers.message({ data: { type: 'ACTIVATE_UPDATE' } }); assert.equal(activated, true);
});
