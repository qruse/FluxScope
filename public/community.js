// Community board: writing a post on /community/ and deleting one on /community/<id>/. No account: a nickname and a
// password that deletes the post later, like the guest comments (public/comments.js).
(() => {
  const en = document.documentElement.lang === 'en';
  const t = en ? {
    sending: 'Posting…', confirmDelete: 'Delete', cancel: 'Cancel', password: 'Password used when posting',
    errors: {
      invalid_nickname: 'Use a 2–20 character nickname (no <, > or @)', reserved_nickname: 'That nickname is reserved',
      invalid_password: 'Use a 4–64 character password', invalid_title: 'Titles must be 2–80 characters',
      invalid_body: 'Posts must be 1–5,000 characters', too_many_links: 'Up to three links per post',
      rate_limited: 'One post a minute and ten a day. Please try again later', duplicate: 'That post is already up',
      wrong_credentials: 'The password is incorrect', not_found: 'This post was already deleted', default: 'Something went wrong. Please try again',
    },
  } : {
    sending: '등록 중…', confirmDelete: '삭제', cancel: '취소', password: '작성할 때 입력한 비밀번호',
    errors: {
      invalid_nickname: '닉네임은 2~20자로 입력해 주세요 (<, >, @ 제외)', reserved_nickname: '사용할 수 없는 닉네임임',
      invalid_password: '비밀번호는 4~64자로 입력해 주세요', invalid_title: '제목은 2~80자로 입력해 주세요',
      invalid_body: '내용은 1~5,000자로 입력해 주세요', too_many_links: '링크는 글 하나에 3개까지',
      rate_limited: '글은 1분에 1개, 하루 10개까지. 잠시 후 다시 시도해 주세요', duplicate: '같은 글이 이미 올라와 있음',
      wrong_credentials: '비밀번호가 맞지 않음', not_found: '이미 삭제된 글임', default: '요청을 처리하지 못했음. 잠시 후 다시 시도해 주세요',
    },
  };
  const errorText = (code) => t.errors[code] || t.errors.default;
  const storage = { get: (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  async function call(method, body) {
    const response = await fetch('/api/community', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'default');
    return data;
  }

  const form = document.querySelector('[data-community-form]');
  if (form) {
    const status = form.querySelector('.comment-status');
    const submit = form.querySelector('button[type="submit"]');
    form.elements.nickname.value = storage.get('fluxscope-nickname');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      submit.disabled = true;
      status.textContent = t.sending;
      const f = form.elements;
      try {
        const { post } = await call('POST', { nickname: f.nickname.value, password: f.password.value, title: f.title.value, body: f.body.value, website: f.website.value });
        storage.set('fluxscope-nickname', f.nickname.value.trim());
        location.href = `${en ? '/en' : ''}/community/${post.id}/`;
      } catch (error) {
        status.textContent = errorText(error.message);
        submit.disabled = false;
      }
    });
  }

  const del = document.querySelector('[data-community-delete]');
  if (del) del.addEventListener('click', () => {
    const box = del.parentElement;
    if (box.querySelector('.comment-delete')) return;
    const node = document.createElement('form');
    node.className = 'comment-delete';
    const password = Object.assign(document.createElement('input'), { type: 'password', placeholder: t.password, maxLength: 64, required: true, autocomplete: 'current-password' });
    password.setAttribute('aria-label', t.password);
    const cancel = Object.assign(document.createElement('button'), { type: 'button', className: 'comment-link', textContent: t.cancel, onclick: () => node.remove() });
    const ok = Object.assign(document.createElement('button'), { type: 'submit', className: 'comment-link comment-danger', textContent: t.confirmDelete });
    const status = Object.assign(document.createElement('p'), { className: 'comment-status' });
    node.append(password, cancel, ok, status);
    node.addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        await call('DELETE', { id: Number(del.dataset.communityDelete), password: password.value });
        location.href = `${en ? '/en' : ''}/community/`;
      } catch (error) { status.textContent = errorText(error.message); }
    });
    box.append(node);
    password.focus();
  });
})();
