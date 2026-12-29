/* Account editor: edits group "ours" in data/accounts.json and commits it
   through the GitHub API with the user's own fine-grained token. */
(() => {
  'use strict';
  const OWNER = 'Re4nyk', REPO = 'pulse-board', PATH = 'data/accounts.json', BRANCH = 'main';
  const TOKEN_KEY = 'pulse.gh.token';
  const PLATFORMS = [
    [/\/\/(www\.)?t\.me\//i, 'Telegram', 'tg'], [/youtube\.com\//i, 'YouTube', 'yt'], [/instagram\.com\//i, 'Instagram', 'ig'],
    [/facebook\.com\//i, 'Facebook', 'fb'], [/tiktok\.com\//i, 'TikTok', 'tt'], [/(^|\/\/|\.)(x|twitter)\.com\//i, 'X', 'x'],
    [/threads\.(net|com)\//i, 'Threads', 'th'],
  ];
  const $ = (s) => document.querySelector(s);
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null) e.append(c);
    return e;
  };

  function parse(url) {
    url = (url || '').trim();
    if (!/^https:\/\//i.test(url)) return { error: 'Посилання має починатися з https://' };
    const p = PLATFORMS.find(([re]) => re.test(url));
    if (!p) return { error: 'Невідома платформа' };
    const [, platform, key] = p;
    let u; try { u = new URL(url); } catch (e) { return { error: 'Неправильне посилання' }; }
    const parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    let handle;
    if (key === 'fb' && parts[0] === 'profile.php') handle = 'profile.php?id=' + (u.searchParams.get('id') || '');
    else if (key === 'yt') handle = parts[0] === 'channel' ? 'channel/' + parts[1] : parts[0] && (parts[0].startsWith('@') ? parts[0] : '@' + parts[0]);
    else if (key === 'tg' && parts[0] === 's') handle = parts[1];
    else handle = parts[0];
    if (key === 'tt' || key === 'th') handle = (handle || '').replace(/^@/, '');
    if (!handle) return { error: 'Не вдалося знайти назву акаунта в посиланні' };
    return { platform, key, handle, id: `${key}:${handle}`, url: url.split('?fbclid')[0] };
  }

  let cfg = null, rows = [], original = '';
  const brigades = () => [...new Set(['44 ОМБр', ...rows.map((r) => r.brigade)])];

  function render() {
    const tb = $('#rows');
    tb.replaceChildren(...rows.map((r, i) => {
      const p = parse(r.url);
      const changed = JSON.stringify(r) !== r._orig;
      return el('tr', { class: changed ? 'changed' : null },
        el('td', {}, el('select', { 'aria-label': 'Бригада', onchange: (e) => { r.brigade = e.target.value; render(); } },
          brigades().map((b) => el('option', { value: b, text: b, selected: b === r.brigade })))),
        el('td', {}, el('input', { type: 'text', value: r.unit, 'aria-label': 'Підрозділ', list: 'units', onchange: (e) => { r.unit = e.target.value.trim() || 'Бригада (штаб)'; render(); } })),
        el('td', {}, el('input', { type: 'url', value: r.url, placeholder: 'https://t.me/…', 'aria-label': 'Посилання', onchange: (e) => { r.url = e.target.value.trim(); render(); } }),
          p.error ? el('div', { class: 'bad', text: p.error }) : null),
        el('td', { class: 'plat', text: p.platform || '—' }),
        el('td', {}, el('input', { type: 'checkbox', checked: r.verified, 'aria-label': 'Підтверджено', onchange: (e) => { r.verified = e.target.checked; render(); } })),
        el('td', {}, el('button', { class: 'w-btn', 'aria-label': 'Видалити', text: '✕', onclick: () => { rows.splice(i, 1); render(); } })));
    }));
    const dl = document.getElementById('units') || document.body.appendChild(el('datalist', { id: 'units' }));
    dl.replaceChildren(...[...new Set(['Бригада (штаб)', ...rows.map((r) => r.unit)])].map((u) => el('option', { value: u })));
  }

  function msg(t, kind) { const m = $('#msg'); m.textContent = t; m.className = 'msg ' + (kind || ''); }
  function token() {
    const t = $('#token').value.trim();
    try { if ($('#remember').checked && t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
    return t;
  }
  // Byte by byte: spreading the whole file into one call overflows the stack.
  const b64 = (s) => { let bin = ''; for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b); return btoa(bin); };
  const unb64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), (c) => c.charCodeAt(0)));
  async function gh(path, opts = {}) {
    const r = await fetch('https://api.github.com/repos/' + OWNER + '/' + REPO + path, {
      ...opts, headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token(), 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
    });
    if (!r.ok) {
      const t = await r.text();
      const why = r.status === 401 ? 'ключ недійсний або прострочений' : r.status === 403 || r.status === 404 ? 'у ключа немає потрібного дозволу для pulse-board' : r.status === 409 ? 'файл щойно змінився, оновіть сторінку' : 'GitHub відповів ' + r.status;
      console.warn(t);
      throw new Error(why);
    }
    return r.status === 204 ? null : r.json();
  }

  async function save() {
    if (!token()) { msg('Вставте ключ GitHub (інструкція вище).', 'err'); return; }
    const bad = rows.map((r) => parse(r.url)).findIndex((p) => p.error);
    if (bad >= 0) { msg(`Рядок ${bad + 1}: ${parse(rows[bad].url).error}.`, 'err'); return; }
    msg('Зберігаю…');
    try {
      const cur = await gh(`/contents/${PATH}?ref=${BRANCH}`);
      const fresh = JSON.parse(unb64(cur.content));
      const ua = fresh.accounts.filter((a) => (a.group || 'ours') !== 'ours');
      const seen = new Set();
      const ours = [];
      for (const r of rows) {
        const p = parse(r.url);
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        const prev = fresh.accounts.find((a) => a.id === p.id) || {};
        ours.push({ ...prev, id: p.id, group: 'ours', brigade: r.brigade, unit: r.unit || 'Бригада (штаб)',
          level: (r.unit || 'Бригада (штаб)') === 'Бригада (штаб)' ? 'brigade' : 'unit',
          platform: p.platform, handle: p.handle, url: p.url, verified: !!r.verified });
      }
      fresh.accounts = [...ours, ...ua.filter((a) => !seen.has(a.id))];
      const body = JSON.stringify(fresh, null, 1) + '\n';
      await gh(`/contents/${PATH}`, { method: 'PUT', body: JSON.stringify({ message: 'accounts: edited on settings page', content: b64(body), sha: cur.sha, branch: BRANCH }) });
      cfg = fresh; load(cfg);
      msg(`Збережено: ${ours.length} акаунтів. Сайт оновиться за 1–2 хвилини, цифри — після збору.`, 'ok');
    } catch (e) { msg('Не збережено: ' + e.message + '.', 'err'); }
  }

  async function runNow() {
    if (!token()) { msg('Вставте ключ GitHub (інструкція вище).', 'err'); return; }
    try {
      await gh('/actions/workflows/collect.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: BRANCH }) });
      msg('Збір запущено. Нові цифри з’являться приблизно за 5 хвилин.', 'ok');
    } catch (e) { msg('Не вдалося запустити: ' + e.message + '.', 'err'); }
  }

  function load(c) {
    rows = c.accounts.filter((a) => (a.group || 'ours') === 'ours').map((a) => ({ brigade: a.brigade, unit: a.unit, url: a.url, verified: a.verified !== false }));
    for (const r of rows) Object.defineProperty(r, '_orig', { value: JSON.stringify(r), enumerable: false, writable: true });
    original = JSON.stringify(rows);
    render();
  }

  async function boot() {
    try { const t = localStorage.getItem(TOKEN_KEY); if (t) { $('#token').value = t; $('#remember').checked = true; } } catch (e) { /* ignore */ }
    cfg = await fetch('data/accounts.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => r.json());
    load(cfg);
    $('#add').addEventListener('click', () => { rows.push({ brigade: '44 ОМБр', unit: 'Бригада (штаб)', url: '', verified: true }); render(); $('#rows tr:last-child input[type=url]').focus(); });
    $('#save').addEventListener('click', save);
    $('#run').addEventListener('click', runNow);
    window.addEventListener('beforeunload', (e) => { if (JSON.stringify(rows) !== original) { e.preventDefault(); e.returnValue = ''; } });
  }
  boot();
})();
