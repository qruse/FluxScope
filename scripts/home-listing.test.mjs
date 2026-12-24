import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../worker/index.js', import.meta.url));
const bundled = await build({ entryPoints: [source], bundle: true, write: false, format: 'esm', platform: 'neutral', target: 'es2022' });
const template = '<html><body><p data-dynamic-total-wrap hidden><span data-dynamic-total></span></p><div data-dynamic-column></div><ol data-dynamic-latest-list data-skip="1" data-limit="4"></ol></body></html>';

async function withWorker(posts, lang, run) {
 const mf = new Miniflare(convertV4MiniflareOptions({
  modules: true, script: bundled.outputFiles[0].text, compatibilityDate: '2026-09-25',
  d1Databases: ['DB'], cf: false,
  serviceBindings: { ASSETS: async () => new Response(template, { headers: { 'Content-Type': 'text/html' } }) },
 }));
 try {
  // First request initializes the real Worker schema in an isolated local D1 database.
  await mf.dispatchFetch('https://hslab.space/api/posts?lang=ko');
  const db = await mf.getD1Database('DB');
  for (const p of posts) await db.prepare('INSERT INTO posts (lang,slug,category,title,description,body,tags,published_at,updated_at,kind) VALUES (?,?,?,?,?,?,?,?,?,?)')
   .bind(lang,p.slug,p.category,p.title,'A sufficiently detailed description for the test','', '[]', p.date,p.date,p.kind||'column').run();
  return await run(mf);
 } finally { await mf.dispose(); }
}
const homeWith = (posts, lang='ko', path=`/${lang==='en'?'en/':''}`) => withWorker(posts, lang, async mf => (await mf.dispatchFetch(`https://hslab.space${path}`, {headers:{'Cache-Control':'no-cache'}})).text());
const latestSlugs = html => Array.from((html.match(/<ol[^>]*data-dynamic-latest-list[^>]*>([\s\S]*?)<\/ol>/)?.[1] || '').matchAll(/href="(?:\/en)?\/blog\/posts\/([^/]+)\//g), m => m[1]);
const day = (i) => new Date(Date.UTC(2026,9,1+i)).toISOString();
const columns = (n) => Array.from({length:n},(_,i)=>({slug:`post-${i}`,category:'ai',title:`Article ${i}`,date:day(i)}));
for (const lang of ['ko','en']) test(`${lang} home lists the columns after the featured one, and the column count`, async () => {
 const rows=columns(7);
 const html=await homeWith(rows,lang);
 assert.deepEqual(latestSlugs(html),rows.slice(-5,-1).reverse().map(p=>p.slug));
 assert.match(html,/<span data-dynamic-total>7<\/span>/);
 assert.equal(/data-dynamic-total-wrap[^>]*hidden/.test(html),false);
});
test('archived news stays out of every list but keeps its own address', async () => {
 const news={slug:'old-news',category:'mobility',title:'Old news',date:day(20),kind:'news'};
 await withWorker([...columns(3),news],'ko', async mf => {
  const get = async (path) => { const r = await mf.dispatchFetch(`https://hslab.space${path}`,{redirect:'manual',headers:{'Cache-Control':'no-cache'}}); return { status:r.status, to:r.headers.get('Location'), text:await r.text() }; };
  for (const path of ['/','/column/','/blog/rss.xml','/dynamic-sitemap.xml','/api/search?lang=ko&q=news']) {
   const { status, text } = await get(path);
   assert.equal(status,200,path); assert.equal(/old-news/.test(text),false,path);
  }
  assert.match((await get('/api/search?lang=ko&q=Article')).text,/post-2/);
  assert.equal((await get('/blog/posts/old-news/')).status,200);
  for (const path of ['/blog/','/blog/ai/','/blog/mobility/','/blog/search/','/blog/tags/gpt/']) {
   const { status, to } = await get(path);
   assert.equal(status,301,path); assert.equal(to,'https://hslab.space/column/',path);
  }
  assert.equal((await get('/en/blog/')).to,'https://hslab.space/en/column/');
 });
});
test('the closed community board: old addresses go home and its API is gone', async () => {
 await withWorker([], 'ko', async mf => {
  for (const [from, to] of [['https://hslab.space/community/', 'https://hslab.space/'], ['https://hslab.space/en/community/12/', 'https://hslab.space/en/']]) {
   const response = await mf.dispatchFetch(from, { redirect: 'manual' });
   assert.equal(response.status, 301, from);
   assert.equal(response.headers.get('Location'), to, from);
  }
  assert.equal((await mf.dispatchFetch('https://hslab.space/api/community')).status, 410);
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
  ['https://hslab.space/agi/', 'https://hslab.space/column/'],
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
