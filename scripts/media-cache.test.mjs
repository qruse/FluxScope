import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';

const path = '/media/00000000-0000-4000-8000-000000000000.webp';
const year = 'public, max-age=31536000, immutable';

function setup() {
  const store = new Map();
  const waits = [];
  const calls = { get: 0, head: 0, db: 0 };
  let exists = true;
  globalThis.caches = { default: {
    async match(key) { return store.get(key.url)?.clone(); },
    async put(key, response) { store.set(key.url, new Response(await response.arrayBuffer(), response)); },
    async delete(key) { return store.delete(key.url); },
  } };
  const object = () => (exists ? { size: 3, httpMetadata: { contentType: 'image/webp' }, httpEtag: '"e"', body: new Blob(['abc']).stream() } : null);
  const env = {
    PUBLISH_TOKEN: 'test-only',
    DB: { prepare() { calls.db++; throw new Error('D1 must not be used'); }, batch() { calls.db++; throw new Error('D1 must not be used'); } },
    IMAGES: { async get() { calls.get++; return object(); }, async head() { calls.head++; return object(); }, async delete() { exists = false; } },
    ASSETS: { async fetch() { return new Response('static', { headers: { 'Content-Type': 'text/plain' } }); } },
  };
  const fetch = async (url, init) => {
    const response = await worker.fetch(new Request(`https://hslab.space${url}`, init), env, { waitUntil: (p) => waits.push(p) });
    const body = await response.text();
    await Promise.all(waits);
    return { response, body };
  };
  return { fetch, calls, store };
}

test('images are served from the edge cache after the first read, without D1', async (t) => {
  t.after(() => { delete globalThis.caches; });
  const { fetch, calls, store } = setup();
  for (let i = 0; i < 3; i++) {
    const { response, body } = await fetch(path);
    assert.equal(response.status, 200);
    assert.equal(body, 'abc');
    assert.equal(response.headers.get('Cache-Control'), year);
    assert.equal(response.headers.get('Content-Type'), 'image/webp');
  }
  assert.deepEqual(calls, { get: 1, head: 0, db: 0 });
  assert.equal([...store.values()][0].headers.get('Cache-Control'), 'public, max-age=86400');
});

test('HEAD and no-cache ask R2, a deleted image is gone and 404s are not stored', async (t) => {
  t.after(() => { delete globalThis.caches; });
  const { fetch, calls, store } = setup();
  await fetch(path);
  await fetch(path, { method: 'HEAD' });
  await fetch(path, { headers: { 'Cache-Control': 'no-cache' } });
  assert.deepEqual(calls, { get: 2, head: 1, db: 0 });
  assert.equal((await fetch(path, { method: 'DELETE' })).response.status, 401);
  assert.equal(store.size, 1);
  assert.equal((await fetch(path, { method: 'DELETE', headers: { Authorization: 'Bearer test-only' } })).response.status, 200);
  assert.equal((await fetch(path)).response.status, 404);
  assert.equal(store.size, 0);
});
