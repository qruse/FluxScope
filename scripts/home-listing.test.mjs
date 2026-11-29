import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../worker/index.js', import.meta.url));
const bundled = await build({ entryPoints: [source], bundle: true, write: false, format: 'esm', platform: 'neutral', target: 'es2022' });
const blogTemplate = '<html><body><div data-dynamic-lead="ai"></div><div data-dynamic-lead="mobility"></div><div data-dynamic-lead="it-devices"></div><section data-dynamic-latest hidden><ol data-dynamic-latest-list></ol></section></body></html>';
const labTemplate = '<html><body><p data-dynamic-total-wrap hidden><span data-dynamic-total></span></p><div data-dynamic-thumbs="3"></div><section data-dynamic-latest hidden><ol data-dynamic-latest-list data-limit="5"></ol></section><section data-community-shown hidden><ol data-community-latest data-limit="5"></ol></section></body></html>';
const communityTemplate = '<html><head><title>Community</title><link rel="canonical" href="https://hslab.space/community/"></head><body><main id="content"><b data-community-total></b><ol data-community-list></ol><p data-community-empty>empty</p><a data-community-more href="#">more</a></main></body></html>';
const templateFor = (path) => /\/community\//.test(path) ? communityTemplate : /\/blog\//.test(path) ? blogTemplate : labTemplate;

async function withWorker(posts, lang, run) {
 const mf = new Miniflare(convertV4MiniflareOptions({
  modules: true, script: bundled.outputFiles[0].text, compatibilityDate: '2026-09-25',
  d1Databases: ['DB'], cf: false,
  serviceBindings: { ASSETS: async (request) => new Response(templateFor(new URL(request.url).pathname), { headers: { 'Content-Type': 'text/html' } }) },
 }));
 try {
  // First request initializes the real Worker schema in an isolated local D1 database.
  await mf.dispatchFetch('https://hslab.space/api/posts?lang=ko');
  const db = await mf.getD1Database('DB');
  for (const p of posts) await db.prepare('INSERT INTO posts (lang,slug,category,title,description,body,tags,published_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
   .bind(lang,p.slug,p.category,p.title,'A sufficiently detailed description for the test','', '[]', p.date,p.date).run();
  return await run(mf);
 } finally { await mf.dispose(); }
}
const homeWith = (posts, lang='ko', path=`/${lang==='en'?'en/':''}blog/`) => withWorker(posts, lang, async mf => (await mf.dispatchFetch(`https://hslab.space${path}`, {headers:{'Cache-Control':'no-cache'}})).text());
const latestSlugs = html => Array.from((html.match(/<ol[^>]*data-dynamic-latest-list[^>]*>([\s\S]*?)<\/ol>/)?.[1] || '').matchAll(/href="(?:\/en)?\/blog\/posts\/([^/]+)\//g), m => m[1]);
const posts = [
 {slug:'iphone-new',category:'it-devices',title:'New iPhone',date:'2026-10-05T13:17:19.347Z'},
 {slug:'buick-new',category:'mobility',title:'New Buick',date:'2026-10-05T12:30:02.861Z'},
 {slug:'ai-new',category:'ai',title:'Newest AI',date:'2026-10-04T23:49:37.359Z'},
];
for (const lang of ['ko','en']) test(`${lang} latest list includes category leads in publication order`, async () => {
 const html = await homeWith([...posts].reverse(),lang);
 assert.deepEqual(latestSlugs(html),posts.map(p=>p.slug));
 assert.equal(/<section[^>]*data-dynamic-latest[^>]*\bhidden\b/.test(html),false);
 for(const post of posts) assert.ok(html.includes(post.title));
});
test('latest list includes the ten newest posts without dropping lead articles', async () => {
 const rows=Array.from({length:12},(_,i)=>({slug:`post-${i}`,category:['ai','mobility','it-devices'][i%3],title:`Article ${i}`,date:new Date(Date.UTC(2026,9,1+i)).toISOString()}));
 assert.deepEqual(latestSlugs(await homeWith(rows)),rows.slice(-10).reverse().map(p=>p.slug));
});
test('a homepage with no articles keeps its latest section hidden', async () => {
 const html=await homeWith([]);
 assert.deepEqual(latestSlugs(html),[]);
 assert.ok(/<section[^>]*data-dynamic-latest[^>]*\bhidden\b/.test(html));
});

test('lab home lists the five newest blog posts and the post count', async () => {
 const rows=Array.from({length:7},(_,i)=>({slug:`post-${i}`,category:'ai',title:`Article ${i}`,date:new Date(Date.UTC(2026,9,1+i)).toISOString()}));
 const html=await homeWith(rows,'ko','/');
 assert.deepEqual(latestSlugs(html),rows.slice(-5).reverse().map(p=>p.slug));
 assert.match(html,/<span data-dynamic-total>7<\/span>/);
 assert.equal(/data-dynamic-total-wrap[^>]*hidden/.test(html),false);
});
test('community: anyone posts with a nickname, the board and the post page show it, the password deletes it', async () => {
 await withWorker([], 'ko', async mf => {
  const send = (method, body, ip = '203.0.113.7') => mf.dispatchFetch('https://hslab.space/api/community', { method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, 'User-Agent': 'Mozilla/5.0' }, body: JSON.stringify(body) });
  const post = { nickname: '지나가던 사람', password: 'pass1234', title: 'Hello <b>board</b>', body: 'First line\nsee https://example.com/a?b=1.\n\nSecond paragraph' };
  // Bad input and a filled honeypot are refused.
  assert.equal((await (await send('POST', { ...post, nickname: 'a' })).json()).error, 'invalid_nickname');
  assert.equal((await (await send('POST', { ...post, nickname: '관리자' })).json()).error, 'reserved_nickname');
  assert.equal((await (await send('POST', { ...post, body: 'https://a.io https://b.io https://c.io https://d.io' })).json()).error, 'too_many_links');
  assert.equal((await send('POST', { ...post, website: 'x' })).status, 400);
  const created = await send('POST', post);
  assert.equal(created.status, 201);
  const { post: saved } = await created.json();
  assert.equal(saved.url, `/community/${saved.id}/`);
  // One post a minute per visitor.
  assert.equal((await send('POST', { ...post, title: 'Again' })).status, 429);
  const board = await (await mf.dispatchFetch('https://hslab.space/community/', { headers: { 'Cache-Control': 'no-cache' } })).text();
  assert.ok(board.includes(`href="/community/${saved.id}/"`));
  assert.ok(board.includes('Hello &lt;b&gt;board&lt;/b&gt;'));
  assert.equal(board.includes('data-community-empty'), false);
  assert.equal(board.includes('data-community-more'), false);
  assert.match(board, /<b data-community-total>1<\/b>/);
  const home = await (await mf.dispatchFetch('https://hslab.space/en/', { headers: { 'Cache-Control': 'no-cache' } })).text();
  assert.ok(home.includes(`href="/en/community/${saved.id}/"`));
  assert.equal(/data-community-shown[^>]*hidden/.test(home), false);
  const page = await (await mf.dispatchFetch(`https://hslab.space/community/${saved.id}/`)).text();
  assert.ok(page.includes('<p>First line<br>see <a href="https://example.com/a?b=1" rel="nofollow ugc noopener" target="_blank">https://example.com/a?b=1</a>.</p><p>Second paragraph</p>'));
  assert.ok(page.includes(`data-page="/community/${saved.id}/"`));
  assert.ok(page.includes(`<link rel="canonical" href="https://hslab.space/community/${saved.id}/">`));
  assert.equal(page.includes('<b>board</b>'), false);
  // Comments under the post use the guest comments.
  const comment = await mf.dispatchFetch('https://hslab.space/api/comments', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.1' }, body: JSON.stringify({ page: `/community/${saved.id}/`, nickname: '댓글러', password: '1234', body: '좋네요' }) });
  assert.equal(comment.status, 201);
  assert.equal((await mf.dispatchFetch('https://hslab.space/community/999/')).status, 404);
  // Only the password deletes it, and the comments go with it.
  assert.equal((await send('DELETE', { id: saved.id, password: 'wrong' })).status, 403);
  assert.equal((await send('DELETE', { id: saved.id, password: 'pass1234' })).status, 200);
  assert.equal((await mf.dispatchFetch(`https://hslab.space/community/${saved.id}/`)).status, 404);
  const db = await mf.getD1Database('DB');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM comments').first()).n, 0);
 });
});
test('old blog URLs redirect permanently to the /blog/ section of hslab.space', async () => {
 const cases = [
  ['https://hslblog.com/', 'https://hslab.space/blog/'],
  ['https://www.hslblog.com/en/', 'https://hslab.space/en/blog/'],
  ['https://hslblog.com/posts/some-post/?x=1', 'https://hslab.space/blog/posts/some-post/?x=1'],
  ['https://hslblog.com/en/ai', 'https://hslab.space/en/blog/ai/'],
  ['https://hslblog.com/rss.xml', 'https://hslab.space/blog/rss.xml'],
  ['https://hslblog.com/privacy/', 'https://hslab.space/privacy/'],
  ['https://hslab.space/en/posts/some-post/', 'https://hslab.space/en/blog/posts/some-post/'],
  ['https://hslab.space/agi/', 'https://hslab.space/blog/ai/'],
  ['https://www.hslab.space/blog/', 'https://hslab.space/blog/'],
 ];
 await withWorker([], 'ko', async mf => {
  for (const [from, to] of cases) {
   const response = await mf.dispatchFetch(from, { redirect: 'manual', headers: { 'Cache-Control': 'no-cache' } });
   assert.equal(response.status, 301, from);
   assert.equal(response.headers.get('Location'), to, from);
  }
  // The lab home itself is not an old blog URL, and the API keeps answering on the old domain.
  assert.equal((await mf.dispatchFetch('https://hslab.space/', { headers: { 'Cache-Control': 'no-cache' } })).status, 200);
  assert.equal((await mf.dispatchFetch('https://hslblog.com/api/posts?lang=ko')).status, 200);
 });
});
