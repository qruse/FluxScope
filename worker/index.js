import { micromark } from 'micromark';
import { validateEditorial, validateRendered } from '../shared/editorial.mjs';
import { gfm, gfmHtml } from 'micromark-extension-gfm';

const categories = new Set(['ai', 'mobility', 'it-devices']);
const legacyAI = new Set(['agi', 'physical-ai', 'other-ai']);
const normalizeCategory = (category) => legacyAI.has(category) ? 'ai' : category;
const categoryNames = {
  ko: { ai: 'AI', mobility: '모빌리티', 'it-devices': 'IT기기' },
  en: { ai: 'AI', mobility: 'Mobility', 'it-devices': 'IT Devices' },
};
// HSL Lab is the main site; the blog lives under /blog/ (Korean) and /en/blog/ (English).
const origin = 'https://hslab.space';
// The blog's former domain: every page there redirects permanently to the same page on the lab site.
const legacyHosts = new Set(['hslblog.com', 'www.hslblog.com']);
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const xml = escape;
const blogHome = (lang) => `${lang === 'en' ? '/en' : ''}/blog/`;
const pathFor = (post) => `${blogHome(post.lang)}posts/${post.slug}/`;
// Article bodies written before the move link to /posts/<slug>/; point them at /blog/ directly instead of through a redirect.
const currentLinks = (html) => html.replace(/href="\/(en\/)?posts\//g, 'href="/$1blog/posts/');
// A paragraph holding only a YouTube link becomes a click-to-play player: the page loads just the thumbnail, and the
// youtube-nocookie iframe (allowed by frame-src in the CSP) replaces it on click. The link still works without JS.
const youtubeId = /^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^"]*&amp;)?v=|shorts\/)|youtu\.be\/)([\w-]{11})/;
const youtubeScript = `<style>.yt-embed{margin:1.6rem 0}.yt-embed a,.yt-embed iframe{position:relative;display:block;width:100%;aspect-ratio:16/9;border:0;border-radius:6px;overflow:hidden;background:#000}.yt-embed img{width:100%;height:100%;object-fit:cover;opacity:.85}.yt-embed a span{position:absolute;inset:50% auto auto 50%;width:68px;height:48px;margin:-24px 0 0 -34px;border-radius:12px;background:#e00}.yt-embed a span::after{content:'';position:absolute;left:27px;top:14px;border:10px solid transparent;border-left:17px solid #fff}.yt-embed figcaption{margin-top:.5rem;font-size:.85rem;color:var(--muted,#647582)}</style><script>document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[data-yt]');if(!a)return;e.preventDefault();var f=document.createElement('iframe');f.src='https://www.youtube-nocookie.com/embed/'+a.dataset.yt+'?autoplay=1';f.title=a.dataset.title;f.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';f.allowFullscreen=true;a.replaceWith(f)});</script>`;
const youtubeEmbeds = (html) => {
  let found = false;
  const out = html.replace(/<p><a href="([^"]+)">([^<]+)<\/a><\/p>/g, (tag, href, text) => {
    const id = href.match(youtubeId)?.[1];
    if (!id) return tag;
    found = true;
    return `<figure class="yt-embed"><a href="${href}" data-yt="${id}" data-title="${text}" target="_blank" rel="noopener"><img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt="${text}" width="480" height="360" loading="lazy" decoding="async"><span aria-hidden="true"></span></a><figcaption>▶ ${text}</figcaption></figure>`;
  });
  return found ? out + youtubeScript : out;
};
const urlFor = (post) => `${origin}${pathFor(post)}`;
const rowToSummary = (post) => ({ lang: post.lang, slug: post.slug, kind: post.kind || 'news', category: normalizeCategory(post.category), title: post.title, description: post.description, imageUrl: post.image_url, imageAlt: post.image_alt, tags: JSON.parse(post.tags), publishedAt: post.published_at, updatedAt: post.updated_at, url: pathFor(post) });

function listingCard(post, lang, variant = '') {
  const category = normalizeCategory(post.category);
  const read = lang === 'ko' ? '글 읽기' : 'Read article';
  const image = post.image_url ? `<img class="card-visual" src="${escape(post.image_url)}" alt="${escape(post.image_alt || post.title)}" loading="${variant === 'featured' ? 'eager' : 'lazy'}" decoding="async" />` : '';
  const date = new Date(post.published_at).toLocaleDateString(lang === 'ko' ? 'ko-KR' : 'en-US', { year: 'numeric', month: lang === 'ko' ? 'long' : 'short', day: 'numeric', timeZone: 'Asia/Seoul' });
  return `<article class="post-card${variant ? ` ${variant}` : ''}"><a class="card-link" href="${escape(pathFor(post))}" aria-label="${escape(`${read}: ${post.title}`)}"><div class="card-media taped">${image}</div><div class="card-copy"><div class="eyebrow"><span class="category-pip"></span>${escape(categoryNames[lang][category])}<span class="eyebrow-sep">/</span><time datetime="${escape(post.published_at)}">${escape(date)}</time></div><h3 class="pen-under">${escape(post.title)}</h3><p>${escape(post.description)}</p></div></a></article>`;
}

// One row of a latest list: date, topic and title, with the post's thumbnail where the list asks for it (data-thumbs).
function latestRow(post, lang, thumbs = false) {
  const category = normalizeCategory(post.category);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Seoul' }).formatToParts(new Date(post.published_at)).map((part) => [part.type, part.value]));
  const thumb = thumbs && post.image_url ? `<img class="latest-thumb" src="${escape(post.image_url)}" alt="" loading="lazy" decoding="async" />` : thumbs ? '<span class="latest-thumb"></span>' : '';
  return `<li><a class="latest-row" href="${escape(pathFor(post))}">${thumb}<time datetime="${escape(post.published_at)}">${parts.year}.${parts.month}.${parts.day}</time><span class="latest-cat">${escape(categoryNames[lang][category])}</span><span class="latest-title">${escape(post.title)}</span></a></li>`;
}

async function listingPage(request, env, lang, url) {
  const asset = await env.ASSETS.fetch(request);
  if (request.method !== 'GET' || !asset.ok || !env.DB) return asset;
  // The community board and the lab home show community posts; ?before=<id> pages back through the board.
  const board = /^\/(?:en\/)?community\/$/.test(url.pathname);
  const withCommunity = board || /^\/(?:en\/)?$/.test(url.pathname);
  const before = board ? Number(url.searchParams.get('before')) || 0 : 0;
  const pageSize = 30;
  let results;
  let communityPosts = [];
  let communityTotal = 0;
  try {
    ({ results } = await env.DB.prepare('SELECT lang, slug, kind, category, title, description, image_url, image_alt, published_at FROM posts WHERE lang = ? ORDER BY published_at DESC LIMIT 200').bind(lang).all());
    if (withCommunity) {
      const [list, total] = await Promise.all([
        env.DB.prepare(`${communityListSql}${before > 0 ? ' WHERE p.id < ?' : ''} ORDER BY p.id DESC LIMIT ?`).bind(...(before > 0 ? [before, pageSize + 1] : [pageSize + 1])).all(),
        env.DB.prepare('SELECT COUNT(*) AS n FROM community_posts').first(),
      ]);
      communityPosts = list.results;
      communityTotal = total?.n || 0;
    }
  } catch (error) {
    console.error('Could not load dynamic listings', error);
    return asset;
  }
  if (!results.length && !communityPosts.length) return asset;
  const more = communityPosts.length > pageSize;
  if (more) communityPosts = communityPosts.slice(0, pageSize);
  // News and columns are listed apart; a slot that wants columns says data-kind="column".
  const columns = results.filter((post) => post.kind === 'column');
  const news = results.filter((post) => post.kind !== 'column');
  const pool = (element) => element.getAttribute('data-kind') === 'column' ? columns : news;
  const byCategory = new Map([...categories].map((category) => [category, news.filter((post) => normalizeCategory(post.category) === category)]));
  const rewritten = new HTMLRewriter()
    .on('[data-community-list]', {
      element(element) {
        if (communityPosts.length) element.setInnerContent(communityPosts.map((post) => communityItem(post, lang)).join(''), { html: true });
      },
    })
    .on('[data-community-more]', {
      element(element) {
        if (more) element.setAttribute('href', `${lang === 'en' ? '/en' : ''}/community/?before=${communityPosts.at(-1).id}`);
        else element.remove();
      },
    })
    .on('[data-community-latest]', {
      element(element) {
        const limit = Number(element.getAttribute('data-limit')) || 5;
        element.setInnerContent(communityPosts.slice(0, limit).map((post) => communityLatestRow(post, lang)).join(''), { html: true });
      },
    })
    .on('[data-community-total]', {
      element(element) {
        element.setInnerContent(String(communityTotal));
      },
    })
    .on('[data-community-shown]', {
      element(element) {
        if (communityPosts.length) element.removeAttribute('hidden');
      },
    })
    .on('[data-community-empty]', {
      element(element) {
        if (communityPosts.length) element.remove();
      },
    })
    .on('[data-dynamic-column]', {
      element(element) {
        element.setInnerContent(columns.map((post) => listingCard(post, lang)).join(''), { html: true });
      },
    })
    .on('[data-dynamic-category]', {
      element(element) {
        const posts = byCategory.get(element.getAttribute('data-dynamic-category')) || [];
        if (!posts.length) return;
        const wrapper = element.getAttribute('class')?.includes('horizontal-scroll-track') ? 'scroll-item' : '';
        element.prepend(posts.map((post) => wrapper ? `<div class="${wrapper}">${listingCard(post, lang)}</div>` : listingCard(post, lang)).join(''), { html: true });
      },
    })
    .on('[data-dynamic-lead]', {
      element(element) {
        // Lead slots hold the latest static post per category; a newer D1 post replaces it.
        const [post] = byCategory.get(element.getAttribute('data-dynamic-lead')) || [];
        const staticDate = Date.parse(element.getAttribute('data-published') || '');
        if (!post || Date.parse(post.published_at) <= staticDate) return;
        element.setInnerContent(listingCard(post, lang, element.getAttribute('data-lead-variant') || ''), { html: true });
      },
    })
    .on('[data-dynamic-feature]', {
      element(element) {
        // The lab home's feature card: the newest post of its kind with its image, summary and a read button.
        const [post] = pool(element);
        if (!post) return;
        const ko = lang === 'ko';
        const label = element.getAttribute('data-kind') === 'column' ? (ko ? '최신 칼럼' : 'Latest column') : (ko ? '최신 글' : 'Latest post');
        const image = post.image_url ? `<a class="gh-feat-ph" href="${escape(pathFor(post))}" tabindex="-1"><img src="${escape(post.image_url)}" alt="${escape(post.image_alt || post.title)}" loading="lazy" decoding="async" /></a>` : '';
        element.setAttribute('data-slug', post.slug);
        element.setInnerContent(`${image}<div class="gh-feat-tx"><span class="gh-pill">${label}</span><h3><a href="${escape(pathFor(post))}">${escape(post.title)}</a></h3><p>${escape(post.description || '')}</p><div class="gh-seg"><a class="gh-read" href="${escape(pathFor(post))}">${ko ? '칼럼 읽기 →' : 'Read the column →'}</a><a href="${lang === 'en' ? '/en' : ''}/column/">${ko ? '칼럼 전체' : 'All columns'}</a></div></div>`, { html: true });
      },
    })
    .on('[data-dynamic-latest]', {
      element(element) {
        if (pool(element).length) element.removeAttribute('hidden');
      },
    })
    .on('[data-dynamic-latest-list]', {
      element(element) {
        // Latest means publication order, including posts already featured in the lead.
        const limit = Number(element.getAttribute('data-limit')) || 10;
        const thumbs = element.hasAttribute('data-thumbs');
        element.setInnerContent(pool(element).slice(0, limit).map((post) => latestRow(post, lang, thumbs)).join(''), { html: true });
      },
    })
    .on('[data-dynamic-thumbs]', {
      element(element) {
        const posts = pool(element).filter((post) => post.image_url).slice(0, Number(element.getAttribute('data-dynamic-thumbs')) || 3);
        element.setInnerContent(posts.map((post, i) => `<a class="taped" href="${escape(pathFor(post))}" title="${escape(post.title)}"><img src="${escape(post.image_url)}" alt="${escape(post.image_alt || post.title)}" loading="${i ? 'lazy' : 'eager'}" decoding="async" /></a>`).join(''), { html: true });
      },
    })
    .on('[data-dynamic-total]', {
      element(element) {
        element.setInnerContent(String(pool(element).length));
      },
    })
    .on('[data-dynamic-total-wrap]', {
      element(element) {
        element.removeAttribute('hidden');
      },
    })
    .on('[data-dynamic-count]', {
      element(element) {
        const staticCount = Number(element.getAttribute('data-static-count')) || 0;
        element.setInnerContent(String(staticCount + (byCategory.get(element.getAttribute('data-dynamic-count'))?.length || 0)));
      },
    })
    .on('[data-dynamic-empty]', {
      element(element) {
        if (byCategory.get(element.getAttribute('data-dynamic-empty'))?.length) element.remove();
      },
    }).transform(asset);
  const headers = new Headers(rewritten.headers);
  headers.set('Cache-Control', 'no-store');
  headers.delete('Content-Length');
  headers.delete('ETag');
  headers.delete('Last-Modified');
  return new Response(rewritten.body, { status: rewritten.status, statusText: rewritten.statusText, headers });
}
const responseHeaders = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=60' };
const imageTypes = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };
const imageLimit = 5 * 1024 * 1024;
let schemaReady;

function ensureSchema(db) {
  if (!schemaReady) {
    // One batch = one round trip; the first request of every new isolate waits for it.
    schemaReady = db.batch([`CREATE TABLE IF NOT EXISTS posts (
      lang TEXT NOT NULL CHECK (lang IN ('ko', 'en')),
      slug TEXT NOT NULL,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      body TEXT NOT NULL,
      image_url TEXT,
      image_alt TEXT,
      tags TEXT NOT NULL DEFAULT '[]',
      published_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'news',
      PRIMARY KEY (lang, slug)
    )`, 'CREATE INDEX IF NOT EXISTS posts_published ON posts(lang, published_at DESC)', ...commentSchema, ...communitySchema]
      .map((sql) => db.prepare(sql))).catch((error) => {
      schemaReady = undefined;
      throw error;
    });
  }
  return schemaReady;
}

const commentSchema = [
  `CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    page TEXT NOT NULL,
    parent_id INTEGER REFERENCES comments(id),
    nickname TEXT NOT NULL,
    mention TEXT,
    body TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    ip_hash TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS comments_page ON comments(page, id)',
  'CREATE INDEX IF NOT EXISTS comments_ip ON comments(ip_hash, created_at)',
  `CREATE TABLE IF NOT EXISTS page_views (
    day TEXT NOT NULL,
    page TEXT NOT NULL,
    views INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, page)
  )`,
  // Unlisted drafts: one bilingual preview per slug under a random token, never in listings, feeds, sitemaps or search.
  `CREATE TABLE IF NOT EXISTS previews (
    token TEXT NOT NULL,
    lang TEXT NOT NULL,
    slug TEXT NOT NULL,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    body TEXT NOT NULL,
    image_url TEXT,
    image_alt TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    PRIMARY KEY (token, lang)
  )`,
  'CREATE INDEX IF NOT EXISTS previews_slug ON previews(slug)',
  // Visitor votes on /projects/ai-mafia/: one per visitor (hashed IP) per game day, changeable until the vote closes.
  `CREATE TABLE IF NOT EXISTS mafia_votes (
    game INTEGER NOT NULL,
    day INTEGER NOT NULL,
    voter TEXT NOT NULL,
    seat TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (game, day, voter)
  )`,
  // Visitor picks on /projects/ai-oracle-benchmark/: one per visitor (hashed IP) per match, changeable until kickoff.
  `CREATE TABLE IF NOT EXISTS oracle_votes (
    round INTEGER NOT NULL,
    question TEXT NOT NULL,
    voter TEXT NOT NULL,
    choice TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (round, question, voter)
  )`,
  // Working files per slug (both payloads and the internal review record), so article handoffs never go through Git.
  `CREATE TABLE IF NOT EXISTS drafts (
    slug TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
];

// Guest comments: nickname + password per comment, one reply level, @mention of the replied-to nickname.
// Blog articles and lab project pages (/projects/<id>/) take comments; group 2 marks a D1 post.
const articleCommentPage = /^\/(en\/)?(?:blog\/(?:(posts)|ai|mobility|it-devices)|projects)\/([a-z0-9]+(?:-[a-z0-9]+)*)\/$/;
// Community posts (/community/<id>/) take comments too; both language pages share the Korean path as the key.
const commentPage = { test: (page) => articleCommentPage.test(page) || communityPage.test(page) };
const reservedNicknames = /^(?:hsl|admin|administrator|관리자|운영자)$/i;
const commentError = (code, status) => json({ error: code }, status);
const toBase64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)));
const fromBase64 = (value) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return toBase64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256));
}

function sameString(a, b) {
  let mismatch = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) mismatch |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return mismatch === 0;
}

async function readJson(request, limit) {
  if (Number(request.headers.get('Content-Length')) > limit) return null;
  try {
    const text = await request.text();
    return text.length > limit ? null : JSON.parse(text);
  } catch { return null; }
}

async function commentPageExists(env, request, page) {
  const post = page.match(communityPage);
  if (post) return Boolean(await env.DB.prepare('SELECT 1 FROM community_posts WHERE id = ?').bind(Number(post[1])).first());
  const match = page.match(articleCommentPage);
  if (!match) return false;
  if (match[2]) return Boolean(await env.DB.prepare('SELECT 1 FROM posts WHERE lang = ? AND slug = ?').bind(match[1] ? 'en' : 'ko', match[3]).first());
  const asset = await env.ASSETS.fetch(new Request(new URL(page, request.url)));
  return asset.ok;
}

const rowToComment = (row) => ({
  id: row.id, parentId: row.parent_id, createdAt: row.created_at, deleted: Boolean(row.deleted),
  nickname: row.deleted ? '' : row.nickname, mention: row.deleted ? null : row.mention, body: row.deleted ? '' : row.body,
});

async function comments(request, env, url) {
  if (request.method === 'GET') {
    const page = url.searchParams.get('page') || '';
    if (!commentPage.test(page)) return commentError('invalid_page', 400);
    const { results } = await env.DB.prepare('SELECT id, parent_id, nickname, mention, body, deleted, created_at FROM comments WHERE page = ? ORDER BY id LIMIT 1000').bind(page).all();
    return json({ comments: results.map(rowToComment) });
  }
  const admin = authorized(request, env.PUBLISH_TOKEN);
  const payload = await readJson(request, 8000);
  if (!payload || typeof payload !== 'object') return commentError('invalid_request', 400);
  if (request.method === 'POST') {
    if (payload.website) return commentError('invalid_request', 400);
    const page = String(payload.page || '');
    const nickname = String(payload.nickname || '').normalize('NFC').trim().replace(/\s+/g, ' ');
    const password = String(payload.password || '');
    const body = String(payload.body || '').normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\n{3,}/g, '\n\n').trim();
    if (!commentPage.test(page)) return commentError('invalid_page', 400);
    if ([...nickname].length < 2 || [...nickname].length > 20 || /[\u0000-\u001f\u007f<>@]/.test(nickname)) return commentError('invalid_nickname', 400);
    if (!admin && reservedNicknames.test(nickname)) return commentError('reserved_nickname', 400);
    if (password.length < 4 || password.length > 64) return commentError('invalid_password', 400);
    if (!body || [...body].length > 1000) return commentError('invalid_body', 400);
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const ipHash = toBase64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`fluxscope-comments:${ip}`))).slice(0, 24);
    const now = Date.now();
    const recent = await env.DB.prepare('SELECT SUM(created_at > ?) AS minute, COUNT(*) AS day FROM comments WHERE ip_hash = ? AND created_at > ?')
      .bind(new Date(now - 60000).toISOString(), ipHash, new Date(now - 86400000).toISOString()).first();
    if (!admin && ((recent?.minute || 0) >= 3 || (recent?.day || 0) >= 30)) return commentError('rate_limited', 429);
    let parentId = null;
    let mention = null;
    if (payload.parentId != null) {
      parentId = Number(payload.parentId);
      const parent = await env.DB.prepare('SELECT id, parent_id, nickname, deleted, page FROM comments WHERE id = ?').bind(parentId).first();
      if (!parent || parent.page !== page || parent.parent_id !== null) return commentError('invalid_parent', 400);
      const replyToId = payload.replyToId == null ? parentId : Number(payload.replyToId);
      if (replyToId === parentId) {
        if (parent.deleted) return commentError('invalid_parent', 400);
        mention = parent.nickname;
      } else {
        const target = await env.DB.prepare('SELECT nickname, parent_id, deleted FROM comments WHERE id = ?').bind(replyToId).first();
        if (!target || target.parent_id !== parentId || target.deleted) return commentError('invalid_parent', 400);
        mention = target.nickname;
      }
    }
    if (!(await commentPageExists(env, request, page))) return commentError('page_not_found', 404);
    await env.DB.prepare("UPDATE comments SET ip_hash = '' WHERE ip_hash != '' AND created_at < ?").bind(new Date(now - 30 * 86400000).toISOString()).run();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const createdAt = new Date(now).toISOString();
    const result = await env.DB.prepare('INSERT INTO comments (page, parent_id, nickname, mention, body, password_hash, password_salt, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(page, parentId, nickname, mention, body, await hashPassword(password, salt), toBase64(salt), ipHash, createdAt).run();
    return json({ comment: rowToComment({ id: result.meta.last_row_id, parent_id: parentId, nickname, mention, body, deleted: 0, created_at: createdAt }) }, 201);
  }
  if (request.method === 'DELETE') {
    const id = Number(payload.id);
    const row = Number.isInteger(id) ? await env.DB.prepare('SELECT id, parent_id, nickname, password_hash, password_salt, deleted FROM comments WHERE id = ?').bind(id).first() : null;
    if (!row || row.deleted) return commentError('not_found', 404);
    if (!admin) {
      // Deletion needs both the nickname and the password used when posting.
      const nickname = String(payload.nickname || '').normalize('NFC').trim().replace(/\s+/g, ' ');
      const password = String(payload.password || '');
      const passwordOk = password && password.length <= 64 && sameString(await hashPassword(password, fromBase64(row.password_salt)), row.password_hash);
      if (!passwordOk || nickname !== row.nickname) return commentError('wrong_credentials', 403);
    }
    const replies = row.parent_id === null ? await env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE parent_id = ?').bind(id).first() : { n: 0 };
    if (replies.n) await env.DB.prepare("UPDATE comments SET deleted = 1, body = '', mention = NULL WHERE id = ?").bind(id).run();
    else await env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(id).run();
    if (row.parent_id !== null) {
      // A removed root stays only as a placeholder while it still has replies.
      await env.DB.prepare('DELETE FROM comments WHERE id = ? AND deleted = 1 AND NOT EXISTS (SELECT 1 FROM comments WHERE parent_id = ?)').bind(row.parent_id, row.parent_id).run();
    }
    return json({ deleted: true });
  }
  return commentError('method_not_allowed', 405);
}

// Community board (/community/): anyone writes a post without an account, with a nickname and a password that
// deletes it later, like a guest comment. One board for both languages; /en/community/ shows the same posts in
// English page chrome. Comments under a post reuse the guest comments with page `/community/<id>/`.
// Posts from the Shieldbug app arrive through the same API with source "shieldbug".
const communityPage = /^\/community\/([1-9]\d{0,9})\/$/;
const communitySchema = [
  `CREATE TABLE IF NOT EXISTS community_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nickname TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'web',
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    ip_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS community_ip ON community_posts(ip_hash, created_at)',
];
const communityPath = (id, lang = 'ko') => `${lang === 'en' ? '/en' : ''}/community/${id}/`;
const cleanText = (value) => String(value || '').normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
const cleanLine = (value) => cleanText(value).replace(/\s+/g, ' ').trim();
const communityRow = (row) => ({
  id: row.id, nickname: row.nickname, title: row.title, body: row.body, source: row.source,
  createdAt: row.created_at, comments: row.comments || 0, url: communityPath(row.id),
});
// Post bodies are plain text: escaped, blank lines make paragraphs, and http(s) links become nofollow links.
function communityBody(text) {
  const link = (line) => escape(line).replace(/https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g, (href) => `<a href="${href}" rel="nofollow ugc noopener" target="_blank">${href}</a>`);
  return text.split(/\n{2,}/).map((para) => `<p>${para.split('\n').map(link).join('<br>')}</p>`).join('');
}
const communityListSql = `SELECT p.id, p.nickname, p.title, p.body, p.source, p.created_at,
  (SELECT COUNT(*) FROM comments c WHERE c.page = '/community/' || p.id || '/' AND c.deleted = 0) AS comments
  FROM community_posts p`;

async function community(request, env, url) {
  if (request.method === 'GET') {
    const id = url.searchParams.get('id');
    if (id !== null) {
      const row = /^[1-9]\d{0,9}$/.test(id) ? await env.DB.prepare(`${communityListSql} WHERE p.id = ?`).bind(Number(id)).first() : null;
      return row ? json({ post: communityRow(row) }) : commentError('not_found', 404);
    }
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 30, 1), 50);
    const before = Number(url.searchParams.get('before')) || 0;
    const { results } = await env.DB.prepare(`${communityListSql}${before > 0 ? ' WHERE p.id < ?' : ''} ORDER BY p.id DESC LIMIT ?`).bind(...(before > 0 ? [before, limit] : [limit])).all();
    const total = await env.DB.prepare('SELECT COUNT(*) AS n FROM community_posts').first();
    return json({ posts: results.map(communityRow), total: total?.n || 0 });
  }
  const admin = authorized(request, env.PUBLISH_TOKEN);
  const payload = await readJson(request, 24000);
  if (!payload || typeof payload !== 'object') return commentError('invalid_request', 400);
  if (request.method === 'POST') {
    if (payload.website || (!admin && botAgent.test(request.headers.get('User-Agent') || ''))) return commentError('invalid_request', 400);
    const nickname = cleanLine(payload.nickname);
    const title = cleanLine(payload.title);
    const password = String(payload.password || '');
    const body = cleanText(payload.body).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const source = payload.source === 'shieldbug' ? 'shieldbug' : 'web';
    if ([...nickname].length < 2 || [...nickname].length > 20 || /[<>@]/.test(nickname)) return commentError('invalid_nickname', 400);
    if (!admin && reservedNicknames.test(nickname)) return commentError('reserved_nickname', 400);
    if (password.length < 4 || password.length > 64) return commentError('invalid_password', 400);
    if ([...title].length < 2 || [...title].length > 80) return commentError('invalid_title', 400);
    if (!body || [...body].length > 5000) return commentError('invalid_body', 400);
    // Link spam is the usual way an open board dies: three links per post is plenty for sharing a source.
    if ((body.match(/https?:\/\//g) || []).length > 3) return commentError('too_many_links', 400);
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const ipHash = toBase64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`fluxscope-community:${ip}`))).slice(0, 24);
    const now = Date.now();
    const recent = await env.DB.prepare('SELECT SUM(created_at > ?) AS minute, COUNT(*) AS day FROM community_posts WHERE ip_hash = ? AND created_at > ?')
      .bind(new Date(now - 60000).toISOString(), ipHash, new Date(now - 86400000).toISOString()).first();
    if (!admin && ((recent?.minute || 0) >= 1 || (recent?.day || 0) >= 10)) return commentError('rate_limited', 429);
    // The same text twice in a row is a double click or a bot.
    const last = await env.DB.prepare('SELECT title, body FROM community_posts ORDER BY id DESC LIMIT 1').first();
    if (last && last.title === title && last.body === body) return commentError('duplicate', 409);
    await env.DB.prepare("UPDATE community_posts SET ip_hash = '' WHERE ip_hash != '' AND created_at < ?").bind(new Date(now - 30 * 86400000).toISOString()).run();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const createdAt = new Date(now).toISOString();
    const result = await env.DB.prepare('INSERT INTO community_posts (nickname, title, body, source, password_hash, password_salt, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(nickname, title, body, source, await hashPassword(password, salt), toBase64(salt), ipHash, createdAt).run();
    return json({ post: communityRow({ id: result.meta.last_row_id, nickname, title, body, source, created_at: createdAt }) }, 201);
  }
  if (request.method === 'DELETE') {
    const id = Number(payload.id);
    const row = Number.isInteger(id) && id > 0 ? await env.DB.prepare('SELECT id, password_hash, password_salt FROM community_posts WHERE id = ?').bind(id).first() : null;
    if (!row) return commentError('not_found', 404);
    if (!admin) {
      const password = String(payload.password || '');
      const ok = password && password.length <= 64 && sameString(await hashPassword(password, fromBase64(row.password_salt)), row.password_hash);
      if (!ok) return commentError('wrong_credentials', 403);
    }
    // The post goes with its comments.
    await env.DB.batch([
      env.DB.prepare('DELETE FROM comments WHERE page = ?').bind(`/community/${id}/`),
      env.DB.prepare('DELETE FROM community_posts WHERE id = ?').bind(id),
    ]);
    return json({ deleted: true });
  }
  return commentError('method_not_allowed', 405);
}

function communityItem(post, lang) {
  const date = new Date(post.created_at).toLocaleDateString(lang === 'ko' ? 'ko-KR' : 'en-US', { timeZone: 'Asia/Seoul', month: 'short', day: 'numeric' });
  const excerpt = post.body.replace(/\s+/g, ' ').slice(0, 140);
  const badge = post.source === 'shieldbug' ? '<span class="community-badge">Shieldbug</span>' : '';
  return `<li><a class="community-row" href="${communityPath(post.id, lang)}"><span class="community-title">${badge}${escape(post.title)}${post.comments ? `<span class="community-count">[${post.comments}]</span>` : ''}</span><span class="community-excerpt">${escape(excerpt)}</span><span class="community-meta"><strong>${escape(post.nickname)}</strong><time datetime="${escape(post.created_at)}">${escape(date)}</time></span></a></li>`;
}
function communityLatestRow(post, lang) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Seoul' }).formatToParts(new Date(post.created_at)).map((part) => [part.type, part.value]));
  return `<li><a class="latest-row" href="${communityPath(post.id, lang)}"><time datetime="${escape(post.created_at)}">${parts.year}.${parts.month}.${parts.day}</time><span class="latest-cat">${escape(post.nickname)}</span><span class="latest-title">${escape(post.title)}${post.comments ? ` [${post.comments}]` : ''}</span></a></li>`;
}

async function communityPost(id, lang, env, request) {
  const post = await env.DB.prepare(`${communityListSql} WHERE p.id = ?`).bind(id).first();
  if (!post) return notFound(env, request);
  const ko = lang === 'ko';
  const shell = await env.ASSETS.fetch(new Request(new URL(`${ko ? '' : '/en'}/community/`, request.url)));
  if (!shell.ok) return new Response('Template unavailable', { status: 503 });
  // Both language pages show the same post, so the Korean URL is canonical for both.
  const canonical = `${origin}${communityPath(id)}`;
  const description = post.body.replace(/\s+/g, ' ').slice(0, 150);
  const title = `${post.title} | ${ko ? '커뮤니티' : 'Community'} | HSL Lab`;
  const date = new Date(post.created_at).toLocaleString(ko ? 'ko-KR' : 'en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const list = `${ko ? '' : '/en'}/community/`;
  const html = `<link rel="stylesheet" href="/community.css"><article class="community-post"><header class="article-header article-shell"><nav class="breadcrumbs" aria-label="Breadcrumb"><a href="${list}">${ko ? '커뮤니티' : 'Community'}</a><span>/</span><span aria-current="page">${ko ? '글' : 'Post'}</span></nav><h1>${post.source === 'shieldbug' ? '<span class="community-badge">Shieldbug</span>' : ''}${escape(post.title)}</h1><div class="article-meta"><span>${ko ? '작성자' : 'By'}: <strong>${escape(post.nickname)}</strong></span><span><time datetime="${escape(post.created_at)}">${escape(date)}</time></span></div></header><div class="article-body article-shell community-body">${communityBody(post.body)}</div><div class="article-shell community-tools"><a class="quiet-link" href="${list}">${ko ? '← 목록으로' : '← Back to the list'}</a><span class="sp"></span><button type="button" class="comment-link" data-community-delete="${id}">${ko ? '글 삭제' : 'Delete post'}</button></div></article><section class="comments article-shell" id="comments" data-comments data-lang="${lang}" data-page="/community/${id}/"></section><script src="/comments.js" defer></script><script src="/community.js" defer></script>`;
  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'DiscussionForumPosting', headline: post.title, text: post.body.slice(0, 5000),
    datePublished: post.created_at, url: canonical, author: { '@type': 'Person', name: post.nickname },
    commentCount: post.comments || 0,
  };
  const head = `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`;
  return new HTMLRewriter().on('head', new AppendHead(head)).on('main#content', new ReplaceMain(html)).on('title', new ReplaceText(title))
    .on('meta[name="description"]', new SetAttribute('content', description))
    .on('link[rel="canonical"]', new SetAttribute('href', canonical))
    .on('link[hreflang="ko"]', new SetAttribute('href', canonical))
    .on('link[hreflang="en"]', new SetAttribute('href', `${origin}${communityPath(id, 'en')}`))
    .on('link[hreflang="x-default"]', new SetAttribute('href', canonical))
    .on('meta[property="og:title"]', new SetAttribute('content', title))
    .on('meta[property="og:description"]', new SetAttribute('content', description))
    .on('meta[property="og:url"]', new SetAttribute('content', canonical))
    .on('meta[name="twitter:title"]', new SetAttribute('content', title))
    .on('meta[name="twitter:description"]', new SetAttribute('content', description))
    .on('.lang-switcher a[hreflang="ko"]', new SetAttribute('href', communityPath(id, 'ko')))
    .on('.lang-switcher a[hreflang="en"]', new SetAttribute('href', communityPath(id, 'en')))
    .transform(new Response(shell.body, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }));
}

// Cookie-free visit counts: page path and daily total only, no IP or device data.
const countedPage = /^\/(?:en\/)?(?:blog\/(?:(?:ai|mobility|it-devices|posts|about)\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)?)?|(?:projects|stories|portfolio|community)\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)?|privacy\/|contact\/)?$/;
const botAgent = /bot|crawl|spider|slurp|headless|lighthouse|preview|monitor|curl|wget|python|java\//i;

async function views(request, env, url) {
  if (request.method === 'POST') {
    const page = String((await readJson(request, 500))?.page || '');
    if (!countedPage.test(page) || botAgent.test(request.headers.get('User-Agent') || '')) return new Response(null, { status: 204 });
    if (/\/blog\/(?:posts|ai|mobility|it-devices)\/[a-z0-9-]+\/$/.test(page) && !(await commentPageExists(env, request, page))) return new Response(null, { status: 204 });
    const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
    await env.DB.prepare('INSERT INTO page_views (day, page, views) VALUES (?, ?, 1) ON CONFLICT(day, page) DO UPDATE SET views = views + 1').bind(day, page).run();
    return new Response(null, { status: 204 });
  }
  if (request.method === 'GET') {
    if (!authorized(request, env.PUBLISH_TOKEN)) return json({ error: 'Unauthorized' }, 401);
    const days = Math.min(Math.max(Number(url.searchParams.get('days')) || 30, 1), 365);
    const since = new Date(Date.now() - (days - 1) * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
    const [pages, daily] = await Promise.all([
      env.DB.prepare('SELECT page, SUM(views) AS views FROM page_views WHERE day >= ? GROUP BY page ORDER BY views DESC LIMIT 100').bind(since).all(),
      env.DB.prepare('SELECT day, SUM(views) AS views FROM page_views WHERE day >= ? GROUP BY day ORDER BY day').bind(since).all(),
    ]);
    return json({ since, pages: pages.results, daily: daily.results });
  }
  return json({ error: 'Method not allowed' }, 405);
}

function validText(value, max) { return typeof value === 'string' && value.trim().length > 0 && value.length <= max; }
function parsePost(payload) {
  if (!payload || typeof payload !== 'object' || !['ko', 'en'].includes(payload.lang) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(payload.slug ?? '') || payload.slug.length > 100 || !categories.has(payload.category)) return null;
  if (!validText(payload.title, 180) || !validText(payload.description, 400) || !validText(payload.body, 100000)) return null;
  if (payload.imageUrl && (typeof payload.imageUrl !== 'string' || payload.imageUrl.length > 1000 || !(/^\/(?:images|media)\/[a-zA-Z0-9/_-]+\.(?:png|jpe?g|webp|gif|avif)$/.test(payload.imageUrl) || /^https:\/\/[^\s]+$/.test(payload.imageUrl)))) return null;
  if (payload.imageAlt && !validText(payload.imageAlt, 300)) return null;
  if (payload.tags && (!Array.isArray(payload.tags) || payload.tags.length > 15 || payload.tags.some((tag) => !validText(tag, 40)))) return null;
  if (payload.kind && !['news', 'column'].includes(payload.kind)) return null;
  const publishedAt = payload.publishedAt || new Date().toISOString();
  if (!Number.isFinite(Date.parse(publishedAt)) || new Date(publishedAt).toISOString() !== publishedAt) return null;
  return { ...payload, publishedAt, updatedAt: new Date().toISOString(), tags: payload.tags || [] };
}

function authorized(request, secret) {
  if (!secret || !request.headers.get('Authorization')?.startsWith('Bearer ')) return false;
  const received = request.headers.get('Authorization').slice(7);
  const expected = new TextEncoder().encode(secret);
  const actual = new TextEncoder().encode(received);
  let mismatch = expected.length ^ actual.length;
  for (let i = 0; i < Math.max(expected.length, actual.length); i++) mismatch |= (expected[i] || 0) ^ (actual[i] || 0);
  return mismatch === 0;
}

function imageMatchesType(bytes, type) {
  const signature = Array.from(bytes.slice(0, 12));
  const starts = (...values) => values.every((value, i) => signature[i] === value);
  const ascii = (start, value) => value.split('').every((char, i) => signature[start + i] === char.charCodeAt(0));
  if (type === 'image/png') return starts(137, 80, 78, 71, 13, 10, 26, 10);
  if (type === 'image/jpeg') return starts(255, 216, 255);
  if (type === 'image/gif') return ascii(0, 'GIF87a') || ascii(0, 'GIF89a');
  if (type === 'image/webp') return ascii(0, 'RIFF') && ascii(8, 'WEBP');
  if (type === 'image/avif') return ascii(4, 'ftyp') && (ascii(8, 'avif') || ascii(8, 'avis'));
  return false;
}

// An uploaded image never changes under its name, so browsers keep it for a year. The edge copy lasts a day: a deleted image
// is purged only in the data center that handled the DELETE and expires elsewhere within that day.
const imageCacheControl = 'public, max-age=31536000, immutable';
async function images(request, env, url, ctx) {
  if (!env.IMAGES) return json({ error: 'Image storage is unavailable' }, 503);
  if (url.pathname === '/api/images' && request.method === 'POST') {
    if (!authorized(request, env.PUBLISH_TOKEN)) return json({ error: 'Unauthorized' }, 401);
    const type = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
    if (!imageTypes[type]) return json({ error: 'Use PNG, JPEG, WebP, GIF, or AVIF' }, 415);
    if (Number(request.headers.get('Content-Length')) > imageLimit) return json({ error: 'Image exceeds 5 MB' }, 413);
    if (!request.body) return json({ error: 'Image is empty' }, 400);
    const reader = request.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > imageLimit) { await reader.cancel(); return json({ error: 'Image exceeds 5 MB' }, 413); }
      chunks.push(value);
    }
    if (!size) return json({ error: 'Image is empty' }, 400);
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    if (!imageMatchesType(bytes, type)) return json({ error: 'Image content does not match Content-Type' }, 415);
    const filename = `${crypto.randomUUID()}.${imageTypes[type]}`;
    await env.IMAGES.put(`images/${filename}`, bytes, { httpMetadata: { contentType: type } });
    const path = `/media/${filename}`;
    return json({ url: path, absoluteUrl: `${origin}${path}` }, 201);
  }
  const match = url.pathname.match(/^\/media\/([a-f0-9-]{36}\.(?:png|jpg|webp|gif|avif))$/);
  if (!match) return json({ error: 'Not found' }, 404);
  const cache = globalThis.caches?.default;
  const key = new Request(`${url.origin}${url.pathname}`);
  if (request.method === 'DELETE') {
    if (!authorized(request, env.PUBLISH_TOKEN)) return json({ error: 'Unauthorized' }, 401);
    await env.IMAGES.delete(`images/${match[1]}`);
    await cache?.delete(key);
    return json({ deleted: true });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  // HEAD and no-cache requests always ask R2, so a live check never trusts a cached copy.
  const cacheable = cache && request.method === 'GET' && !/no-cache|max-age=0/i.test(`${request.headers.get('Cache-Control')} ${request.headers.get('Pragma')}`);
  const hit = cacheable && await cache.match(key);
  if (hit) {
    const response = new Response(hit.body, hit);
    response.headers.set('Cache-Control', imageCacheControl);
    return response;
  }
  const object = request.method === 'HEAD' ? await env.IMAGES.head(`images/${match[1]}`) : await env.IMAGES.get(`images/${match[1]}`);
  if (!object) return new Response('Not found', { status: 404 });
  const headers = new Headers({
    'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream',
    'Content-Length': String(object.size),
    'Cache-Control': imageCacheControl,
    'X-Content-Type-Options': 'nosniff',
  });
  if (object.httpEtag) headers.set('ETag', object.httpEtag);
  const response = new Response(request.method === 'HEAD' ? null : object.body, { headers });
  if (cacheable) {
    const stored = new Response(response.clone().body, response);
    stored.headers.set('Cache-Control', 'public, max-age=86400');
    ctx?.waitUntil(cache.put(key, stored));
  }
  return response;
}

// Ownership verification files from search consoles (Naver Search Advisor, Google, Bing).
const verificationFiles = {
  '/naver49434ef5de4a3b4c10115bc34e752ef6.html': 'naver-site-verification: naver49434ef5de4a3b4c10115bc34e752ef6.html',
  '/googlee85d47b6c7d3033e.html': 'google-site-verification: googlee85d47b6c7d3033e.html',
};

// IndexNow: tell Naver, Bing and other participating engines about new or changed URLs.
const indexNowKey = 'ec644d7e01fcc3492c6211c1805fd628';
const indexNowEndpoints = ['https://api.indexnow.org/indexnow', 'https://www.bing.com/indexnow', 'https://searchadvisor.naver.com/indexnow'];

async function submitIndexNow(urls) {
  const urlList = [...new Set(urls)].filter((u) => u.startsWith(`${origin}/`)).slice(0, 10000);
  if (!urlList.length) return [];
  const body = JSON.stringify({ host: new URL(origin).host, key: indexNowKey, keyLocation: `${origin}/${indexNowKey}.txt`, urlList });
  return Promise.all(indexNowEndpoints.map((endpoint) => fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body })
    .then((response) => ({ endpoint, status: response.status }))
    .catch((error) => ({ endpoint, error: String(error) }))));
}

async function sitemapUrls(env, sinceMs) {
  const sitemap = await env.ASSETS.fetch(new Request(`${origin}/sitemap-0.xml`)).then((response) => (response.ok ? response.text() : '')).catch(() => '');
  const urls = [...sitemap.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?/g)]
    .filter(([, , lastmod]) => sinceMs == null || (lastmod && Date.parse(lastmod) >= sinceMs)).map(([, loc]) => loc);
  const { results } = sinceMs == null
    ? await env.DB.prepare('SELECT lang, slug FROM posts').all()
    : await env.DB.prepare('SELECT lang, slug FROM posts WHERE updated_at >= ?').bind(new Date(sinceMs).toISOString()).all();
  return [...urls, ...results.map(urlFor)];
}

async function submitRecentlyChanged(env) {
  if (env.DB) await ensureSchema(env.DB);
  const results = await submitIndexNow(await sitemapUrls(env, Date.now() - 26 * 3600000));
  console.log('IndexNow daily submission', JSON.stringify(results));
}

// Data for the project pages, uploaded once a day with PUBLISH_TOKEN and kept in R2 under the project's prefix:
// weather/ for /projects/beat-kma/ (weather_forecasting repository), duel/ for /projects/ai-duel/ (ai_portfolio_duel)
// and mafia/ for /projects/ai-mafia/ (ai_mafia: latest.json plus one game-NNN.json per finished game),
// oracle/ for /projects/ai-oracle-benchmark/ (hslab_oracle: latest.json, ledger.json, one round-NNNN.json per round),
// usage/ for the unlisted /usage/ page (usage_dashboard: Claude, Codex and Antigravity limits and tokens).
async function projectData(request, env, url) {
  const match = url.pathname.match(/^\/api\/(weather|duel|mafia|oracle|usage)\/((?:verify\/)?[a-z0-9_-]+\.json)$/);
  if (!match) return json({ error: 'Not found' }, 404);
  if (!env.IMAGES) return json({ error: 'Storage is unavailable' }, 503);
  const key = `${match[1]}/${match[2]}`;
  if (request.method === 'PUT') {
    if (!authorized(request, env.PUBLISH_TOKEN)) return json({ error: 'Unauthorized' }, 401);
    const text = await request.text();
    if (text.length > imageLimit) return json({ error: 'File exceeds 5 MB' }, 413);
    try { JSON.parse(text); } catch { return json({ error: 'Invalid JSON' }, 400); }
    await env.IMAGES.put(key, text, { httpMetadata: { contentType: 'application/json; charset=utf-8' } });
    return json({ saved: key });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  const object = request.method === 'HEAD' ? await env.IMAGES.head(key) : await env.IMAGES.get(key);
  if (!object) return json({ error: 'Not found' }, 404);
  return new Response(object.body ?? null, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': match[1] === 'usage' ? 'no-store' : 'public, max-age=300',     // usage/ is re-uploaded every 10 minutes
    },
  });
}

// Visitor votes for the AI Mafia game. The open game, day and living seats come from the uploaded mafia/latest.json,
// so a vote only counts for the day currently shown; ai_mafia closes voting (vote.open = false) before it reads the tally.
async function mafiaVotes(request, env, url) {
  if (!env.IMAGES) return json({ error: 'Storage is unavailable' }, 503);
  const tally = async (game, day) => {
    const { results } = await env.DB.prepare('SELECT seat, COUNT(*) AS n FROM mafia_votes WHERE game = ? AND day = ? GROUP BY seat').bind(game, day).all();
    const counts = Object.fromEntries(results.map((r) => [r.seat, r.n]));
    return { game, day, total: results.reduce((t, r) => t + r.n, 0), tally: counts };
  };
  if (request.method === 'GET') {
    const game = Number(url.searchParams.get('game'));
    const day = Number(url.searchParams.get('day'));
    if (!Number.isInteger(game) || !Number.isInteger(day) || game < 1 || day < 1) return json({ error: 'invalid_day' }, 400);
    return json(await tally(game, day));
  }
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (botAgent.test(request.headers.get('User-Agent') || '')) return json({ error: 'invalid_request' }, 400);
  const payload = await readJson(request, 500);
  const state = await env.IMAGES.get('mafia/latest.json').then((o) => (o ? o.json() : null)).catch(() => null);
  const vote = state?.vote;
  const seat = String(payload?.seat || '');
  if (!vote?.open) return json({ error: 'closed' }, 409);
  if (Number(payload?.game) !== vote.game || Number(payload?.day) !== vote.day) return json({ error: 'stale_day' }, 409);
  if (!Array.isArray(vote.targets) || !vote.targets.includes(seat)) return json({ error: 'invalid_seat' }, 400);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const voter = toBase64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`fluxscope-mafia:${vote.game}:${vote.day}:${ip}`))).slice(0, 24);
  await env.DB.prepare('INSERT INTO mafia_votes (game, day, voter, seat, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(game, day, voter) DO UPDATE SET seat = excluded.seat, created_at = excluded.created_at')
    .bind(vote.game, vote.day, voter, seat, new Date().toISOString()).run();
  return json({ ...(await tally(vote.game, vote.day)), mine: seat });
}

// Visitor picks for the Oracle Benchmark's matches. What can be voted on comes from the uploaded oracle/latest.json: a sports
// question of the current round that has not started. The tally is read back by hslab_oracle and compared with the AIs.
async function oracleVotes(request, env, url) {
  if (!env.IMAGES) return json({ error: 'Storage is unavailable' }, 503);
  const tally = async (round) => {
    const { results } = await env.DB.prepare('SELECT question, choice, COUNT(*) AS n FROM oracle_votes WHERE round = ? GROUP BY question, choice').bind(round).all();
    const counts = {};
    for (const r of results) (counts[r.question] ||= {})[r.choice] = r.n;
    return { round, tally: counts };
  };
  if (request.method === 'GET') {
    const round = Number(url.searchParams.get('round'));
    if (!Number.isInteger(round) || round < 1) return json({ error: 'invalid_round' }, 400);
    return json(await tally(round));
  }
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (botAgent.test(request.headers.get('User-Agent') || '')) return json({ error: 'invalid_request' }, 400);
  const payload = await readJson(request, 500);
  const state = await env.IMAGES.get('oracle/latest.json').then((o) => (o ? o.json() : null)).catch(() => null);
  const current = state?.current;
  const round = Number(payload?.round);
  if (!current || round !== current.round) return json({ error: 'closed' }, 409);
  const question = (current.questions || []).find((q) => q.id === String(payload?.question || ''));
  if (!question || question.arena !== 'sports') return json({ error: 'invalid_question' }, 400);
  if (question.status !== 'open' || Date.now() >= Date.parse(question.start)) return json({ error: 'closed' }, 409);
  const choice = String(payload?.choice || '');
  if (!question.options.includes(choice)) return json({ error: 'invalid_choice' }, 400);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const voter = toBase64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`fluxscope-oracle:${round}:${question.id}:${ip}`))).slice(0, 24);
  await env.DB.prepare('INSERT INTO oracle_votes (round, question, voter, choice, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(round, question, voter) DO UPDATE SET choice = excluded.choice, created_at = excluded.created_at')
    .bind(round, question.id, voter, choice, new Date().toISOString()).run();
  return json({ ...(await tally(round)), mine: choice });
}

// My-voice TTS (/projects/my-voice-tts/): the model runs on the owner's home GPU behind a Cloudflare quick tunnel.
// my_voice_tts/server/tunnel.py re-registers the tunnel URL every minute (PUT /api/tts/backend, PUBLISH_TOKEN); the page
// talks only to this Worker, which adds the shared key and a hashed visitor id. A stale heartbeat means the PC is off.
const ttsStale = 3 * 60 * 1000;
async function ttsBackend(env) {
  const b = await env.IMAGES.get('tts/backend.json').then((o) => (o ? o.json() : null)).catch(() => null);
  return b && Date.now() - Date.parse(b.at) < ttsStale ? b.url : null;
}
async function tts(request, env, url) {
  if (!env.IMAGES) return json({ error: 'Storage is unavailable' }, 503);
  const route = url.pathname.slice('/api/tts/'.length);
  if (route === 'backend') {
    if (request.method !== 'PUT') return json({ error: 'method_not_allowed' }, 405);
    if (!authorized(request, env.PUBLISH_TOKEN)) return json({ error: 'Unauthorized' }, 401);
    const target = String((await readJson(request, 500))?.url || '');
    if (!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(target)) return json({ error: 'invalid_url' }, 400);
    await env.IMAGES.put('tts/backend.json', JSON.stringify({ url: target, at: new Date().toISOString() }), { httpMetadata: { contentType: 'application/json' } });
    return json({ saved: true });
  }
  const backend = await ttsBackend(env);
  const headers = { 'X-HSL-Key': env.PUBLISH_TOKEN || '' };
  if (route === 'status') {
    if (!backend) return json({ online: false });
    try {
      const r = await fetch(`${backend}/health`, { headers, signal: AbortSignal.timeout(5000) });
      return json(r.ok ? { online: true, ...(await r.json()) } : { online: false });
    } catch { return json({ online: false }); }
  }
  // Temporary (10/24): the owner records the Shorts narration on /projects/my-voice-tts/rec/. The PC checks X-Rec-Pass
  // (a passcode kept only on the PC). Remove together with that page.
  if (route === 'rec' || route === 'rec/script' || route === 'rec/tts') {
    if (!backend) return json({ error: 'offline' }, 503);
    const post = route === 'rec';
    if (request.method !== (post ? 'POST' : 'GET')) return json({ error: 'method_not_allowed' }, 405);
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    headers['X-Client'] = toBase64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`fluxscope-tts:${ip}`))).slice(0, 24);
    headers['X-Rec-Pass'] = (request.headers.get('X-Rec-Pass') || '').slice(0, 100);
    const line = /^\d{1,2}$/.test(url.searchParams.get('line') || '') ? `?line=${url.searchParams.get('line')}` : '';
    let body;
    if (post) {
      body = await request.arrayBuffer();
      if (body.byteLength > 8 * 1024 * 1024) return json({ error: 'too_large' }, 413);
      headers['Content-Type'] = 'audio/wav';
    }
    try {
      const r = await fetch(`${backend}/${route}${line}`, { method: request.method, headers, body, signal: AbortSignal.timeout(90000) });
      return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('Content-Type') || 'application/json', 'Cache-Control': 'no-store' } });
    } catch { return json({ error: 'offline' }, 503); }
  }
  if (route !== 'verify' && route !== 'speak') return json({ error: 'Not found' }, 404);
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (botAgent.test(request.headers.get('User-Agent') || '')) return json({ error: 'invalid_request' }, 400);
  if (!backend) return json({ error: 'offline' }, 503);
  const body = await request.arrayBuffer();
  if (body.byteLength > 2 * 1024 * 1024) return json({ error: 'too_large' }, 413);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  headers['X-Client'] = toBase64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`fluxscope-tts:${ip}`))).slice(0, 24);
  headers['Content-Type'] = route === 'verify' ? 'audio/wav' : 'application/json';
  if (route === 'verify') headers['X-Lang'] = url.searchParams.get('lang') === 'en' ? 'en' : 'ko';
  try {
    const r = await fetch(`${backend}/${route}`, { method: 'POST', headers, body, signal: AbortSignal.timeout(90000) });
    return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('Content-Type') || 'application/json', 'Cache-Control': 'no-store' } });
  } catch { return json({ error: 'offline' }, 503); }
}

async function api(request, env, url, ctx) {
  if (url.pathname === '/api/images') return images(request, env, url);
  if (url.pathname.startsWith('/api/tts/')) return tts(request, env, url);
  if (url.pathname === '/api/mafia/vote' || url.pathname === '/api/mafia/votes') {
    if (!env.DB) return json({ error: 'Database binding is unavailable' }, 503);
    return mafiaVotes(request, env, url);
  }
  if (url.pathname === '/api/oracle/vote' || url.pathname === '/api/oracle/votes') {
    if (!env.DB) return json({ error: 'Database binding is unavailable' }, 503);
    return oracleVotes(request, env, url);
  }
  if (/^\/api\/(weather|duel|mafia|oracle|usage)\//.test(url.pathname)) return projectData(request, env, url);
  if (!env.DB) return json({ error: 'Database binding is unavailable' }, 503);
  if (url.pathname === '/api/comments') return comments(request, env, url);
  if (url.pathname === '/api/community') return community(request, env, url);
  if (url.pathname === '/api/views') return views(request, env, url);
  if (url.pathname === '/api/indexnow' && request.method === 'POST') {
    if (!authorized(request, env.PUBLISH_TOKEN)) return json({ error: 'Unauthorized' }, 401);
    const payload = await readJson(request, 100000);
    const urls = Array.isArray(payload?.urls) && payload.urls.length ? payload.urls.map(String) : await sitemapUrls(env, null);
    return json({ submitted: urls.length, results: await submitIndexNow(urls) });
  }
  if (url.pathname === '/api/posts' && request.method === 'GET') {
    const lang = url.searchParams.get('lang') || 'ko';
    if (!['ko', 'en'].includes(lang)) return json({ error: 'Invalid language' }, 400);
    const slug = url.searchParams.get('slug');
    if (slug !== null) {
      const row = await env.DB.prepare('SELECT * FROM posts WHERE lang = ? AND slug = ?').bind(lang, slug).first();
      if (!row) return json({ error: 'Not found' }, 404);
      return json({ ...rowToSummary(row), body: row.body });
    }
    const category = url.searchParams.get('category');
    if (category && !categories.has(category)) return json({ error: 'Invalid category' }, 400);
    const filter = category === 'ai' ? " AND category IN ('ai', 'agi', 'physical-ai', 'other-ai')" : category ? ' AND category = ?' : '';
    const sql = `SELECT * FROM posts WHERE lang = ?${filter} ORDER BY published_at DESC LIMIT 100`;
    const { results } = await env.DB.prepare(sql).bind(...(category && category !== 'ai' ? [lang, category] : [lang])).all();
    return json({ posts: results.map(rowToSummary) });
  }
  if (url.pathname === '/api/search' && request.method === 'GET') {
    const lang = url.searchParams.get('lang') || 'ko';
    const q = (url.searchParams.get('q') || '').trim();
    if (!['ko', 'en'].includes(lang) || q.length > 100) return json({ error: 'Invalid query' }, 400);
    if (!q) return json({ posts: [] });
    // Every word must appear somewhere in the post, in any order.
    const patterns = [...new Set(q.split(/\s+/))].slice(0, 5).map((word) => `%${word.replace(/[\\%_]/g, '\\$&')}%`);
    const where = patterns.map(() => "(title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')").join(' AND ');
    const { results } = await env.DB.prepare(`SELECT * FROM posts WHERE lang = ? AND ${where} ORDER BY published_at DESC LIMIT 30`).bind(lang, ...patterns.flatMap((pattern) => [pattern, pattern, pattern])).all();
    return json({ posts: results.map(rowToSummary) });
  }
  if (url.pathname === '/api/posts' && request.method === 'POST') {
    if (!authorized(request, env.PUBLISH_TOKEN)) return json({ error: 'Unauthorized' }, 401);
    if (Number(request.headers.get('Content-Length')) > 300000) return json({ error: 'Payload too large' }, 413);
    let payload;
    try {
      const reader = request.body?.getReader();
      if (!reader) return json({ error: 'Invalid JSON' }, 400);
      const chunks = [];
      let bytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 300000) { await reader.cancel(); return json({ error: 'Payload too large' }, 413); }
        chunks.push(value);
      }
      const body = new Uint8Array(bytes);
      let offset = 0;
      for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
      payload = JSON.parse(new TextDecoder().decode(body));
    } catch { return json({ error: 'Invalid JSON' }, 400); }
    // A bundle { posts: [ko, en] } is validated in full and written in one D1 batch, so both languages publish together or not at all.
    const bundle = Array.isArray(payload?.posts);
    const payloads = bundle ? payload.posts : [payload];
    if (!payloads.length || payloads.length > 2) return json({ error: 'A bundle holds one or two language versions' }, 400);
    const posts = payloads.map(parsePost);
    if (posts.some((post) => !post)) return json({ error: 'Invalid post. Required: lang, slug, category, title, description, body.' }, 400);
    if (bundle && (new Set(posts.map((post) => post.lang)).size !== posts.length || new Set(posts.map((post) => post.slug)).size !== 1 || new Set(posts.map((post) => post.category)).size !== 1)) {
      return json({ error: 'Bundle versions must share slug and category and use different languages' }, 400);
    }
    const existing = await env.DB.batch(posts.map((post) => env.DB.prepare('SELECT published_at FROM posts WHERE lang = ? AND slug = ?').bind(post.lang, post.slug)));
    const current = existing.map((result) => result.results[0]);
    // Grandfather only dates read from D1, never a backdated new payload.
    const details = posts.flatMap((post, i) => [...validateEditorial(post, { existingPublishedAt: current[i]?.published_at }), ...validateRendered(micromark(post.body, { extensions: [gfm()], htmlExtensions: [gfmHtml()] }))].map((error) => (bundle ? `${post.lang}: ${error}` : error)));
    if (details.length) return json({ error: 'Editorial validation failed', details }, 422);
    if (current.some(Boolean) && request.headers.get('If-Match') !== 'update') return json({ error: 'Post exists. Set If-Match: update to replace it.' }, 409);
    const updatedAt = new Date().toISOString();
    posts.forEach((post, i) => { if (current[i]) post.publishedAt = current[i].published_at; post.updatedAt = updatedAt; });
    // A payload without `kind` keeps the article's current kind, so re-publishing a column never turns it back into news.
    await env.DB.batch(posts.map((post) => env.DB.prepare(`INSERT INTO posts (lang, slug, category, title, description, body, image_url, image_alt, tags, published_at, updated_at, kind)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, 'news'))
      ON CONFLICT(lang, slug) DO UPDATE SET category=excluded.category, title=excluded.title, description=excluded.description, body=excluded.body, image_url=excluded.image_url, image_alt=excluded.image_alt, tags=excluded.tags, updated_at=excluded.updated_at, kind=COALESCE(?, kind)`)
      .bind(post.lang, post.slug, post.category, post.title, post.description, post.body, post.imageUrl || null, post.imageAlt || null, JSON.stringify(post.tags), post.publishedAt, post.updatedAt, post.kind || null, post.kind || null)));
    ctx?.waitUntil(submitIndexNow(posts.map(urlFor)));
    ctx?.waitUntil(env.DB.prepare('DELETE FROM previews WHERE slug = ?').bind(posts[0].slug).run());
    const written = posts.map((post) => ({ lang: post.lang, url: pathFor(post), publishedAt: post.publishedAt, updatedAt: post.updatedAt }));
    return json(bundle ? { posts: written } : written[0], current.every(Boolean) ? 200 : 201);
  }
  if (url.pathname === '/api/previews') return previews(request, env, url);
  if (url.pathname === '/api/drafts') return drafts(request, env, url);
  if (url.pathname === '/api/posts' && request.method === 'DELETE') {
    if (!authorized(request, env.PUBLISH_TOKEN)) return json({ error: 'Unauthorized' }, 401);
    const lang = url.searchParams.get('lang');
    const slug = url.searchParams.get('slug');
    if (!['ko', 'en'].includes(lang) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug || '')) return json({ error: 'Invalid language or slug' }, 400);
    const result = await env.DB.prepare('DELETE FROM posts WHERE lang = ? AND slug = ?').bind(lang, slug).run();
    if (result.meta.changes > 0) ctx?.waitUntil(submitIndexNow([urlFor({ lang, slug })]));
    return json({ deleted: result.meta.changes > 0 });
  }
  return json({ error: 'Not found' }, 404);
}

const previewPath = (lang, token) => `${blogHome(lang)}preview/${token}/`;
// Previews hold unfinished drafts: editorial problems come back as warnings instead of blocking the write.
async function previews(request, env, url) {
  if (!authorized(request, env.PUBLISH_TOKEN)) return json({ error: 'Unauthorized' }, 401);
  if (request.method === 'DELETE') {
    const slug = url.searchParams.get('slug') || '';
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return json({ error: 'Invalid slug' }, 400);
    const result = await env.DB.prepare('DELETE FROM previews WHERE slug = ?').bind(slug).run();
    return json({ deleted: result.meta.changes > 0 });
  }
  if (request.method !== 'POST') return json({ error: 'Not found' }, 404);
  const payload = await readJson(request, 300000);
  const payloads = Array.isArray(payload?.posts) ? payload.posts : [];
  if (!payloads.length || payloads.length > 2) return json({ error: 'Send { posts: [en, ko] }' }, 400);
  const posts = payloads.map(parsePost);
  if (posts.some((post) => !post)) return json({ error: 'Invalid post. Required: lang, slug, category, title, description, body.' }, 400);
  if (new Set(posts.map((post) => post.lang)).size !== posts.length || new Set(posts.map((post) => post.slug)).size !== 1) return json({ error: 'Versions must share slug and use different languages' }, 400);
  const existing = await env.DB.batch(posts.map((post) => env.DB.prepare('SELECT published_at FROM posts WHERE lang = ? AND slug = ?').bind(post.lang, post.slug)));
  const warnings = posts.flatMap((post, i) => [...validateEditorial(post, { existingPublishedAt: existing[i].results[0]?.published_at }), ...validateRendered(micromark(post.body, { extensions: [gfm()], htmlExtensions: [gfmHtml()] }))].map((error) => `${post.lang}: ${error}`));
  const token = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM previews WHERE slug = ? OR created_at < ?').bind(posts[0].slug, new Date(Date.now() - 30 * 86400000).toISOString()),
    ...posts.map((post) => env.DB.prepare('INSERT INTO previews (token, lang, slug, category, title, description, body, image_url, image_alt, tags, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(token, post.lang, post.slug, post.category, post.title, post.description, post.body, post.imageUrl || null, post.imageAlt || null, JSON.stringify(post.tags), now)),
  ]);
  return json({ posts: posts.map((post) => ({ lang: post.lang, url: previewPath(post.lang, token) })), warnings }, 201);
}

async function drafts(request, env, url) {
  if (!authorized(request, env.PUBLISH_TOKEN)) return json({ error: 'Unauthorized' }, 401);
  const slug = url.searchParams.get('slug') || '';
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return json({ error: 'Invalid slug' }, 400);
  if (request.method === 'GET') {
    const row = await env.DB.prepare('SELECT data, updated_at FROM drafts WHERE slug = ?').bind(slug).first();
    return row ? json({ ...JSON.parse(row.data), updatedAt: row.updated_at }) : json({ error: 'Not found' }, 404);
  }
  if (request.method !== 'PUT') return json({ error: 'Not found' }, 404);
  const payload = await readJson(request, 600000);
  if (!Array.isArray(payload?.posts) || !payload.posts.length || payload.posts.length > 2 || payload.posts.some((post) => post?.slug !== slug)) return json({ error: 'Send { posts: [en, ko], review } for this slug' }, 400);
  if (payload.review !== undefined && typeof payload.review !== 'string') return json({ error: 'review must be Markdown text' }, 400);
  const updatedAt = new Date().toISOString();
  await env.DB.prepare('INSERT INTO drafts (slug, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(slug) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
    .bind(slug, JSON.stringify({ posts: payload.posts, review: payload.review ?? '' }), updatedAt).run();
  return json({ slug, updatedAt });
}

class ReplaceMain {
  constructor(html) { this.html = html; }
  element(element) { element.setInnerContent(this.html, { html: true }); }
}
class ReplaceText {
  constructor(value) { this.value = value; }
  element(element) { element.setInnerContent(this.value); }
}
class SetAttribute {
  constructor(name, value) { this.name = name; this.value = value; }
  element(element) { element.setAttribute(this.name, this.value); }
}
class SetLanguage {
  constructor(lang) { this.lang = lang; }
  element(element) { element.setAttribute('lang', this.lang); }
}
class SetArticle {
  element(element) { element.setAttribute('content', 'article'); }
}
class AppendHead {
  constructor(html) { this.html = html; }
  element(element) { element.append(this.html, { html: true }); }
}

let imageDimensions;
async function loadImageDimensions(env, request) {
  if (!imageDimensions) {
    imageDimensions = env.ASSETS.fetch(new Request(new URL('/image-dimensions.json', request.url)))
      .then((response) => (response.ok ? response.json() : {})).catch(() => ({}));
  }
  return imageDimensions;
}
const sizeAttributes = (dimensions, src) => (dimensions[src] ? ` width="${dimensions[src][0]}" height="${dimensions[src][1]}"` : '');

// Width and height from the first bytes of a PNG, JPEG or WebP file.
function headerSize(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (start, text) => [...text].every((c, i) => bytes[start + i] === c.charCodeAt(0));
  if (bytes.length > 24 && ascii(1, 'PNG')) return [v.getUint32(16), v.getUint32(20)];
  if (bytes.length > 30 && ascii(0, 'RIFF') && ascii(8, 'WEBP')) {
    if (ascii(12, 'VP8X')) return [1 + (bytes[24] | bytes[25] << 8 | bytes[26] << 16), 1 + (bytes[27] | bytes[28] << 8 | bytes[29] << 16)];
    if (ascii(12, 'VP8 ')) return [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff];
    if (ascii(12, 'VP8L')) { const b = v.getUint32(21, true); return [(b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1]; }
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let i = 2; i + 9 < bytes.length;) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const marker = bytes[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [v.getUint16(i + 7), v.getUint16(i + 5)];
      i += 2 + v.getUint16(i + 2);
    }
  }
  return null;
}
const mediaSizes = new Map();
// Adds sizes for /media/ images (uploaded through the API after the last build) to the static manifest.
async function withMediaSizes(env, dimensions, sources) {
  const missing = [...new Set(sources)].filter((src) => src?.startsWith('/media/') && !dimensions[src]);
  if (!missing.length || !env.IMAGES) return dimensions;
  const result = { ...dimensions };
  await Promise.all(missing.map(async (src) => {
    if (!mediaSizes.has(src)) {
      mediaSizes.set(src, env.IMAGES.get(`images/${src.slice('/media/'.length)}`, { range: { offset: 0, length: 65536 } })
        .then(async (object) => (object ? headerSize(new Uint8Array(await object.arrayBuffer())) : null)).catch(() => null));
    }
    const size = await mediaSizes.get(src);
    if (size) result[src] = size;
  }));
  return result;
}

class RemoveElement {
  element(element) { element.remove(); }
}

async function notFound(env, request) {
  const page = await env.ASSETS.fetch(new Request(new URL('/404-not-found/', request.url)));
  return new Response(page.body, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function article(post, env, request, token) {
  const lang = post.lang;
  const title = `${post.title} | ${lang === 'ko' ? 'HSL의 블로그' : "HSL's Blog"}`;
  const canonical = urlFor(post);
  const alternate = urlFor({ lang: lang === 'ko' ? 'en' : 'ko', slug: post.slug });
  const image = post.image_url ? (post.image_url.startsWith('/') ? `${origin}${post.image_url}` : post.image_url) : `${origin}/images/og-default.png`;
  const imageAlt = post.image_alt || post.title;
  const bodyImages = [...post.body.matchAll(/!\[[^\]]*\]\(([^\s)]+)\)/g)].map((m) => m[1]);
  const dimensions = await withMediaSizes(env, await loadImageDimensions(env, request), [post.image_url, ...bodyImages]);
  const imageSize = post.image_url ? dimensions[post.image_url] : [1200, 630];
  const enUrl = lang === 'en' ? canonical : alternate;
  const date = new Date(post.published_at).toLocaleDateString(lang === 'ko' ? 'ko-KR' : 'en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric' });
  const updatedDate = new Date(post.updated_at).toLocaleDateString(lang === 'ko' ? 'ko-KR' : 'en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric' });
  const category = normalizeCategory(post.category);
  const categoryName = categoryNames[lang][category];
  const labHome = lang === 'ko' ? '/' : '/en/';
  const home = blogHome(lang);
  const about = `${home}about/`;
  // A column's trail goes through the columns list; news goes through the news home and its topic.
  const isColumn = post.kind === 'column';
  const crumbs = isColumn
    ? [[lang === 'ko' ? '칼럼' : 'Columns', `${labHome}column/`]]
    : [[lang === 'ko' ? '뉴스' : 'News', home], [categoryName, `${home}${category}/`]];
  const tags = JSON.parse(post.tags);
  // Google prefers several representative images: the thumbnail first, then the body figures with known sizes.
  const figures = [...new Set(bodyImages)].filter((src) => src.startsWith('/') && dimensions[src])
    .map((src) => ({ '@type': 'ImageObject', url: `${origin}${src}`, width: dimensions[src][0], height: dimensions[src][1] }));
  const jsonLd = [
    {
      '@context': 'https://schema.org', '@type': 'BlogPosting', headline: post.title, inLanguage: lang,
      description: post.description, mainEntityOfPage: canonical,
      image: [imageSize ? { '@type': 'ImageObject', url: image, width: imageSize[0], height: imageSize[1] } : image, ...figures],
      datePublished: post.published_at, dateModified: post.updated_at,
      author: { '@type': 'Person', name: 'HSL', url: `${origin}${about}` },
      publisher: { '@type': 'Organization', name: 'HSL Lab', url: `${origin}/`, logo: { '@type': 'ImageObject', url: `${origin}/images/logo.png`, width: 512, height: 512 } },
      isPartOf: { '@type': 'Blog', name: lang === 'ko' ? 'HSL의 블로그' : "HSL's Blog", url: `${origin}${home}` },
      articleSection: categoryName, keywords: tags.join(', '),
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'HSL Lab', item: `${origin}${labHome}` },
        ...crumbs.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 2, name, item: `${origin}${path}` })),
        { '@type': 'ListItem', position: crumbs.length + 2, name: post.title, item: canonical },
      ],
    },
  ];
  // Published articles carry one ad after the 3-line summary (before the second heading) and one after the body.
  const ads = !token && adsOn(env);
  const ad = ads ? adUnit(env, lang) : '';
  const withArticleAd = (body) => {
    const second = body.indexOf('<h2', body.indexOf('<h2') + 1);
    return ad && body.indexOf('<h2') >= 0 && second > 0 ? `${body.slice(0, second)}${ad}${body.slice(second)}` : body;
  };
  const head = `${ads ? adHead(env) : ''}<meta property="article:published_time" content="${escape(post.published_at)}"><meta property="article:modified_time" content="${escape(post.updated_at)}"><script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`;
  const html = `<article><header class="article-header article-shell">${token ? `<p class="preview-banner" role="note"><strong>${lang === 'ko' ? '미리보기' : 'Preview'}</strong> — ${lang === 'ko' ? '아직 발행 전인 글이며 목록·검색에 나오지 않음' : 'not published; hidden from listings and search'}</p>` : ''}<nav class="breadcrumbs" aria-label="Breadcrumb">${crumbs.map(([name, path]) => `<a href="${escape(path)}">${escape(name)}</a><span>/</span>`).join('')}<span aria-current="page">${lang === 'ko' ? '글' : 'Article'}</span></nav><h1>${escape(post.title)}</h1><p class="article-dek">${escape(post.description)}</p><div class="article-meta"><span>${lang === 'ko' ? '작성자' : 'By'}: <strong>HSL</strong></span><span>${lang === 'ko' ? '발행일' : 'Published'}: <time datetime="${escape(post.published_at)}">${escape(date)}</time></span><span>${lang === 'ko' ? '수정일' : 'Updated'}: <time datetime="${escape(post.updated_at)}">${escape(updatedDate)}</time></span></div></header>${post.image_url ? `<div class="article-shell article-figure"><div class="taped"><img class="article-visual" src="${escape(post.image_url)}" alt="${escape(imageAlt)}"${sizeAttributes(dimensions, post.image_url)} loading="eager" fetchpriority="high" decoding="async" /></div></div>` : ''}<div class="article-body article-shell">${withArticleAd(youtubeEmbeds(currentLinks(micromark(post.body, { extensions: [gfm()], htmlExtensions: [gfmHtml()] })).replace(/<img src="([^"]+)"/g, (tag, src) => `<img src="${src}"${sizeAttributes(dimensions, src.replace(/&amp;/g, '&'))} loading="lazy" decoding="async"`)))}</div>${ad ? `<div class="article-shell">${ad}</div>` : ''}<div class="article-end article-shell"><div class="tag-list">${tags.map((tag) => `<span>#${escape(tag)}</span>`).join('')}</div><p class="author-note">${lang === 'ko' ? '글: <strong>HSL</strong> · 사실 주장엔 1차 출처 링크를 닮 · 안 써 본 제품을 써 본 척하지 않음 · <a href="' + about + '">검증 방식 보기</a>' : 'By <strong>HSL</strong> · Factual claims link to their primary sources · Nothing is written up as hands-on testing unless it was · <a href="' + about + '">How posts are checked</a>'}</p></div></article>${token ? '' : `<section class="comments article-shell" id="comments" data-comments data-lang="${lang}" data-page="${escape(pathFor(post))}"></section><script src="/comments.js" defer></script>`}`;
  const shell = await env.ASSETS.fetch(new Request(new URL(about, request.url)));
  if (!shell.ok) return new Response('Template unavailable', { status: 503 });
  const alternateLang = lang === 'ko' ? 'en' : 'ko';
  const rewriter = new HTMLRewriter().on('html', new SetLanguage(lang)).on('head', new AppendHead(head)).on('main#content', new ReplaceMain(html)).on('title', new ReplaceText(title))
    .on('meta[name="description"]', new SetAttribute('content', post.description))
    .on('link[rel="canonical"]', new SetAttribute('href', canonical))
    .on(`link[hreflang="${lang}"]`, new SetAttribute('href', canonical))
    .on(`link[hreflang="${alternateLang}"]`, new SetAttribute('href', alternate))
    .on('link[hreflang="x-default"]', new SetAttribute('href', enUrl))
    .on('meta[property="og:locale"]', new SetAttribute('content', lang === 'ko' ? 'ko_KR' : 'en_US'))
    .on('meta[property="og:locale:alternate"]', new SetAttribute('content', lang === 'ko' ? 'en_US' : 'ko_KR'))
    .on('meta[property="og:image:width"]', imageSize ? new SetAttribute('content', String(imageSize[0])) : new RemoveElement())
    .on('meta[property="og:image:height"]', imageSize ? new SetAttribute('content', String(imageSize[1])) : new RemoveElement())
    .on('meta[property="og:type"]', new SetArticle())
    .on('meta[property="og:title"]', new SetAttribute('content', title))
    .on('meta[property="og:description"]', new SetAttribute('content', post.description))
    .on('meta[property="og:url"]', new SetAttribute('content', canonical))
    .on('meta[property="og:image"]', new SetAttribute('content', image))
    .on('meta[property="og:image:alt"]', new SetAttribute('content', imageAlt))
    .on('meta[name="twitter:title"]', new SetAttribute('content', title))
    .on('meta[name="twitter:description"]', new SetAttribute('content', post.description))
    .on('meta[name="twitter:image"]', new SetAttribute('content', image))
    .on(`.lang-switcher a[hreflang="${lang}"]`, new SetAttribute('href', token ? previewPath(lang, token) : pathFor(post)))
    .on(`.lang-switcher a[hreflang="${alternateLang}"]`, new SetAttribute('href', token ? previewPath(alternateLang, token) : alternate.replace(origin, '')));
  if (token) rewriter.on('meta[name="robots"]', new SetAttribute('content', 'noindex, nofollow'));
  return rewriter.transform(new Response(shell.body, { headers: token ? { ...responseHeaders, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } : ads ? { ...responseHeaders, 'Content-Security-Policy': adCsp } : responseHeaders }));
}

// The static sitemap lists home and category pages; their lastmod is the newest D1 post they show.
async function staticSitemap(request, env) {
  const response = await env.ASSETS.fetch(request);
  if (!response.ok) return response;
  const { results } = await env.DB.prepare('SELECT lang, category, updated_at FROM posts').all();
  const newest = new Map();
  const bump = (key, date) => { if (!newest.has(key) || newest.get(key) < date) newest.set(key, date); };
  for (const post of results) {
    const home = blogHome(post.lang);
    bump(post.lang === 'ko' ? '/' : '/en/', post.updated_at);
    bump(home, post.updated_at);
    bump(`${home}${normalizeCategory(post.category)}/`, post.updated_at);
  }
  const body = (await response.text()).replace(/<url><loc>([^<]+)<\/loc>(?!<lastmod>)/g, (entry, loc) => {
    const date = newest.get(new URL(loc).pathname);
    return date ? `${entry}<lastmod>${xml(date)}</lastmod>` : entry;
  });
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
}

async function dynamicSitemap(env) {
  const { results } = await env.DB.prepare('SELECT lang, slug, updated_at FROM posts ORDER BY updated_at DESC').all();
  const langsBySlug = new Map();
  for (const post of results) langsBySlug.set(post.slug, [...(langsBySlug.get(post.slug) || []), post.lang]);
  const alternates = (slug) => {
    const langs = langsBySlug.get(slug);
    if (langs.length < 2) return '';
    return [...langs.map((lang) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${xml(urlFor({ lang, slug }))}"/>`), `<xhtml:link rel="alternate" hreflang="x-default" href="${xml(urlFor({ lang: 'en', slug }))}"/>`].join('');
  };
  const entries = results.map((post) => `<url><loc>${xml(urlFor(post))}</loc><lastmod>${xml(post.updated_at)}</lastmod>${alternates(post.slug)}</url>`).join('');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${entries}</urlset>`, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
}

// One feed per language (/blog/rss.xml Korean, /en/blog/rss.xml English) so Naver and readers get a single-language channel.
async function rssFeed(env, lang) {
  const { results } = await env.DB.prepare('SELECT lang, slug, category, title, description, published_at, updated_at FROM posts WHERE lang = ? ORDER BY published_at DESC LIMIT 50').bind(lang).all();
  const home = `${origin}${blogHome(lang)}`;
  const self = `${home}rss.xml`;
  const name = lang === 'ko' ? 'HSL의 블로그' : "HSL's Blog";
  const description = lang === 'ko' ? 'AI 모델, 자동차, IT 기기의 가격·성능·마케팅 주장을 원문으로 따져보는 HSL의 기록' : 'HSL checks prices, benchmarks and marketing claims for AI models, cars and devices against the original sources';
  const built = results.reduce((latest, post) => (post.updated_at > latest ? post.updated_at : latest), results[0]?.updated_at || new Date().toISOString());
  const items = results.map((post) => `<item><title>${xml(post.title)}</title><link>${xml(urlFor(post))}</link><guid isPermaLink="true">${xml(urlFor(post))}</guid><description>${xml(post.description)}</description><category>${xml(categoryNames[lang][normalizeCategory(post.category)])}</category><pubDate>${new Date(post.published_at).toUTCString()}</pubDate></item>`).join('');
  const feed = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${xml(name)}</title><link>${xml(home)}</link><description>${xml(description)}</description><language>${lang}</language><lastBuildDate>${new Date(built).toUTCString()}</lastBuildDate><atom:link href="${xml(self)}" rel="self" type="application/rss+xml"/>${items}</channel></rss>`;
  return new Response(feed, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
}

// Mirrors public/_headers for responses the Worker builds itself. Cloudflare Web Analytics (cookieless, injected by the zone)
// loads its beacon from static.cloudflareinsights.com and reports to cloudflareinsights.com; it was blocked until 2026-10-27.
const securityHeaders = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; frame-src https://www.youtube-nocookie.com; font-src 'self' data:; connect-src 'self' https://cloudflareinsights.com; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests",
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), browsing-topics=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

// AdSense loads only once ADSENSE_PUBLISHER_ID (pub-…) is set; ad units also need ADSENSE_SLOT (the display unit id).
// Ads go on articles, project pages and project stories; the portfolio, home, listings, previews and policy pages never get them.
const adPath = /^\/(?:en\/)?(?:blog\/posts|projects|stories)\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/;
const adsOn = (env) => /^pub-\d+$/.test(env.ADSENSE_PUBLISHER_ID || '');
const adHead = (env) => `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-${env.ADSENSE_PUBLISHER_ID}" crossorigin="anonymous"></script>`;
const adUnit = (env, lang) => (/^\d+$/.test(env.ADSENSE_SLOT || '')
  ? `<aside class="ad-unit" aria-label="${lang === 'ko' ? '광고' : 'Advertisement'}" style="margin:2.5rem 0;min-height:120px"><p style="margin:0 0 .3rem;font-size:.7rem;opacity:.6">${lang === 'ko' ? '광고' : 'Advertisement'}</p><ins class="adsbygoogle" style="display:block" data-ad-client="ca-${env.ADSENSE_PUBLISHER_ID}" data-ad-slot="${env.ADSENSE_SLOT}" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(adsbygoogle=window.adsbygoogle||[]).push({});</script></aside>`
  : '');
// Google's ad scripts and frames come from many hosts, so pages with ads allow any https source for scripts, frames and connections.
const adCsp = securityHeaders['Content-Security-Policy']
  .replace("script-src 'self'", "script-src 'self' https:").replace('frame-src https://www.youtube-nocookie.com', 'frame-src https:').replace("connect-src 'self'", "connect-src 'self' https:");

class FillAd {
  constructor(html) { this.html = html; }
  element(element) { if (this.html) element.replace(this.html, { html: true }); else element.remove(); }
}
class AdBeforeSecondHeading {
  constructor(html) { this.html = html; this.seen = 0; }
  element(element) { if (++this.seen === 2 && this.html) element.before(this.html, { html: true }); }
}

// Static project and story pages mark ad spots with <div data-ad>; they are filled here, or removed while ads are off.
function withAds(response, env, url) {
  if (response.status !== 200 || !(response.headers.get('Content-Type') || '').includes('text/html')) return response;
  const on = adsOn(env) && adPath.test(url.pathname);
  const unit = on ? adUnit(env, url.pathname.startsWith('/en/') ? 'en' : 'ko') : '';
  const rewriter = new HTMLRewriter().on('[data-ad]', new FillAd(unit));
  if (!on) return rewriter.transform(response);
  rewriter.on('head', new AppendHead(adHead(env)));
  if (/^\/(?:en\/)?stories\//.test(url.pathname)) rewriter.on('article.article-body > h2', new AdBeforeSecondHeading(unit));
  const out = rewriter.transform(response);
  const headers = new Headers(out.headers);
  headers.set('Content-Security-Policy', adCsp);
  return new Response(out.body, { status: out.status, statusText: out.statusText, headers });
}

// AdSense checks site ownership on any page, the home page included, so every HTML page names the account once it is set.
// This meta tag is not an ad; ads themselves stay on adPath pages.
function withAdsenseAccount(response, env) {
  if (!adsOn(env) || response.status !== 200 || !(response.headers.get('Content-Type') || '').includes('text/html')) return response;
  return new HTMLRewriter().on('head', new AppendHead(`<meta name="google-adsense-account" content="ca-${env.ADSENSE_PUBLISHER_ID}">`)).transform(response);
}

// The narration recorder records from the microphone and plays the take from a blob: URL; every other page keeps both off.
const micPage = /^\/(?:en\/)?projects\/my-voice-tts\/rec\/$/;  // rec/: temporary narration recorder (10/24)
function withSecurityHeaders(response, url) {
  if (response.status === 101) return response;
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(securityHeaders)) if (!headers.has(name)) headers.set(name, value);
  if (url && micPage.test(url.pathname)) {
    headers.set('Permissions-Policy', securityHeaders['Permissions-Policy'].replace('microphone=()', 'microphone=(self)'));
    headers.set('Content-Security-Policy', `${headers.get('Content-Security-Policy')}; media-src 'self' blob:`);
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// Pages are rendered from D1 on every request, and a slow D1 read made the home page stall for over a second.
// Public pages are kept in the edge cache for a minute; a request with Cache-Control: no-cache (hard refresh, publish script) skips it.
const edgeCachedPath = /^\/(?:en\/)?(?:blog\/(?:(?:ai|mobility|it-devices)\/|posts\/[a-z0-9]+(?:-[a-z0-9]+)*\/)?)?$|^\/(?:en\/)?blog\/rss\.xml$|^\/dynamic-sitemap\.xml$/;
async function edgeCached(request, env, ctx) {
  const url = new URL(request.url);
  const bypass = request.method !== 'GET' || !edgeCachedPath.test(url.pathname) || /no-cache|max-age=0/i.test(`${request.headers.get('Cache-Control')} ${request.headers.get('Pragma')}`);
  const cache = globalThis.caches?.default;
  if (bypass || !cache) return withSecurityHeaders(withAdsenseAccount(await handle(request, env, ctx), env), url);
  const key = new Request(`${url.origin}${url.pathname}`);
  const hit = await cache.match(key);
  if (hit) {
    // The zone's Browser Cache TTL (4 h) would otherwise replace the stored max-age on cache hits and keep old pages in browsers.
    const fresh = new Response(hit.body, hit);
    fresh.headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
    return fresh;
  }
  const response = withSecurityHeaders(withAdsenseAccount(await handle(request, env, ctx), env), url);
  if (response.status === 200) {
    const stored = new Response(response.clone().body, response);
    stored.headers.set('Cache-Control', 'public, max-age=60');
    ctx.waitUntil(cache.put(key, stored));
  }
  return response;
}

export default {
  async fetch(request, env, ctx) {
    return edgeCached(request, env, ctx);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(submitRecentlyChanged(env));
  },
};

// Blog pages that lived at the site root before the blog moved under /blog/.
const blogSection = /^(?:posts|preview|ai|mobility|it-devices|agi|physical-ai|other-ai|search|tags|about)(?:\/|$)|^rss\.xml$/;
// The current path of a pre-move blog URL, or null. The bare home moves only from the old domain: on hslab.space it is the lab home.
function movedBlogPath(pathname, fromLegacyHost = false) {
  const [, en, rest] = pathname.match(/^\/(en(?:\/|$))?(.*)$/);
  if (!blogSection.test(rest) && !(fromLegacyHost && rest === '')) return null;
  const path = `${en ? '/en' : ''}/blog/${rest}`;
  return path.endsWith('/') || /\.[a-z0-9]+$/i.test(path) ? path : `${path}/`;
}

const staticSection = /^\/(?:en\/)?(?:projects|stories|portfolio)\//;
async function handle(request, env, ctx) {
    const url = new URL(request.url);
    // One canonical host: hslblog.com, workers.dev and www redirect permanently, old blog paths to their /blog/ page; the API stays reachable on all of them.
    const legacyHost = legacyHosts.has(url.hostname);
    const wrongHost = legacyHost || url.hostname.endsWith('.workers.dev') || url.hostname === `www.${new URL(origin).hostname}`;
    const insecure = url.protocol === 'http:' && url.hostname === new URL(origin).hostname;
    if ((wrongHost || insecure) && !url.pathname.startsWith('/api/') && (request.method === 'GET' || request.method === 'HEAD')) {
      return Response.redirect(`${origin}${(legacyHost && movedBlogPath(url.pathname, true)) || url.pathname}${url.search}`, 301);
    }
    try {
      // Images come from R2 and these sections are static files: neither waits for the D1 schema check.
      if (url.pathname.startsWith('/media/')) return await images(request, env, url, ctx);
      if (env.DB && !staticSection.test(url.pathname)) await ensureSchema(env.DB);
      if (url.pathname.startsWith('/api/')) return api(request, env, url, ctx);
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
      if (!env.DB) return env.ASSETS.fetch(request);
      if (url.pathname === '/dynamic-sitemap.xml') return dynamicSitemap(env);
      if (url.pathname === '/sitemap-0.xml') return staticSitemap(request, env);
      if (url.pathname === '/blog/rss.xml' || url.pathname === '/en/blog/rss.xml') return rssFeed(env, url.pathname === '/blog/rss.xml' ? 'ko' : 'en');
      // Search engine ownership files are served verbatim; the asset handler would redirect *.html to an extensionless URL.
      if (Object.hasOwn(verificationFiles, url.pathname)) return new Response(verificationFiles[url.pathname], { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      // ads.txt lists the AdSense publisher once ADSENSE_PUBLISHER_ID (pub-…) is set as a Worker variable.
      if (url.pathname === '/ads.txt' && /^pub-\d+$/.test(env.ADSENSE_PUBLISHER_ID || '')) return new Response(`google.com, ${env.ADSENSE_PUBLISHER_ID}, DIRECT, f08c47fec0942fa0\n`, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      if (url.pathname === '/robots.txt') {
        const original = await (await env.ASSETS.fetch(request)).text();
        return new Response(`${original.trim()}\nSitemap: ${origin}/dynamic-sitemap.xml\n`, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
      // One URL per page: every extensionless path without a trailing slash redirects permanently (the asset handler would answer 307 or 200).
      if (!url.pathname.endsWith('/') && !/\.[a-z0-9]+$/i.test(url.pathname)) return Response.redirect(`${origin}${url.pathname}/${url.search}`, 301);
      const oldGptPost = url.pathname.match(/^\/(en\/)?(?:blog\/)?agi\/gpt-6-sol-luna-opus-5-5-cost-performance\/?$/);
      if (oldGptPost) return Response.redirect(`${origin}/${oldGptPost[1] || ''}blog/posts/gpt-6-sol-luna-opus-5-5-cost-per-success/`, 301);
      const oldAiCategory = url.pathname.match(/^\/(en\/)?(?:blog\/)?(?:agi|physical-ai|other-ai)(?:\/.*)?$/);
      if (oldAiCategory) return Response.redirect(`${origin}/${oldAiCategory[1] || ''}blog/ai/`, 301);
      // Project stories first lived under /portfolio/<slug>/; the portfolio's own subpages are kept out of the redirect.
      const oldStory = url.pathname.match(/^\/(en\/)?portfolio\/([a-z0-9]+(?:-[a-z0-9]+)*)\/$/);
      if (oldStory && oldStory[2] !== 'case-studies') return Response.redirect(`${origin}/${oldStory[1] || ''}stories/${oldStory[2]}/${url.search}`, 301);
      const moved = movedBlogPath(url.pathname);
      if (moved) return Response.redirect(`${origin}${moved}${url.search}`, 301);
      // The lab home, the news home and category pages, and the columns page list the newest D1 posts.
      const listingRoute = url.pathname.match(/^\/(en\/)?(?:blog\/(?:(ai|mobility|it-devices)\/)?|column\/|community\/)?$/);
      if (listingRoute) return listingPage(request, env, listingRoute[1] ? 'en' : 'ko', url);
      const communityRoute = url.pathname.match(/^\/(en\/)?community\/([1-9]\d{0,9})\/$/);
      if (communityRoute) return communityPost(Number(communityRoute[2]), communityRoute[1] ? 'en' : 'ko', env, request);
      const preview = url.pathname.match(/^\/(en\/)?blog\/preview\/([a-f0-9]{32})\/$/);
      if (preview) {
        const row = await env.DB.prepare('SELECT *, created_at AS published_at, created_at AS updated_at FROM previews WHERE token = ? AND lang = ?').bind(preview[2], preview[1] ? 'en' : 'ko').first();
        return row ? article(row, env, request, preview[2]) : notFound(env, request);
      }
      const match = url.pathname.match(/^\/(en\/)?blog\/posts\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/);
      if (!match) {
        // Articles that moved from the static build to D1 keep their old category URL as a permanent redirect.
        const legacy = url.pathname.match(/^\/(en\/)?blog\/(?:ai|mobility|it-devices)\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/);
        if (legacy) {
          const moved = await env.DB.prepare('SELECT lang, slug FROM posts WHERE lang = ? AND slug = ?').bind(legacy[1] ? 'en' : 'ko', legacy[2]).first();
          if (moved) return Response.redirect(`${origin}${pathFor(moved)}`, 301);
        }
        return withAds(await env.ASSETS.fetch(request), env, url);
      }
      const post = await env.DB.prepare('SELECT * FROM posts WHERE lang = ? AND slug = ?').bind(match[1] ? 'en' : 'ko', match[2]).first();
      return post ? article(post, env, request) : notFound(env, request);
    } catch (error) {
      console.error(error);
      return json({ error: 'Server error' }, 500);
    }
}
