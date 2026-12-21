/* Pulse: widget dashboard for public social-media counters.
   Layout (tabs and widgets) is kept per device in localStorage and can be
   copied between devices from the ⋯ menu. Data comes from data/*.json,
   which a scheduled GitHub Action refreshes. */
(() => {
  'use strict';
  const CFG = window.PULSE_CONFIG || { dataBase: 'data/', auth: null };
  const STORE = 'pulse.layout.v1';
  const LAYOUT_VER = 4;
  const PLATFORMS = ['Facebook', 'Instagram', 'Telegram', 'YouTube', 'TikTok', 'Threads', 'X'];
  const PLATFORM_COLORS = {
    Facebook: '#4c7bea', Instagram: '#d9468f', Telegram: '#2aa3d9', YouTube: '#e5483b',
    TikTok: '#20c4bc', Threads: '#9a9aa6', X: '#6f7784',
  };
  const PALETTE = ['#4c8df6', '#f0a03c', '#38b27e', '#d9468f', '#8a6cf0', '#e5483b', '#20c4bc', '#c9a227', '#6f7784', '#5aa0c8'];
  const METRICS = { f: 'Підписники', tv: 'Перегляди YouTube (усього)', pv: 'Сер. перегляди допису Telegram' };
  const nf = new Intl.NumberFormat('uk-UA');
  const fmt = (v) => (v == null || isNaN(v) ? '—' : nf.format(Math.round(v)));
  const short = (v) => {
    if (v == null || isNaN(v)) return '—';
    const a = Math.abs(v);
    if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace('.', ',') + ' млн';
    if (a >= 1e4) return (v / 1e3).toFixed(1).replace('.', ',').replace(',0', '') + ' тис.';
    return fmt(v);
  };
  const ddmm = (d) => d.slice(8, 10) + '.' + d.slice(5, 7);
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null) e.append(c);
    return e;
  };
  const uid = () => Math.random().toString(36).slice(2, 9);

  // ------------------------------------------------------------------ data
  const D = { accounts: [], brigades: [], snaps: [], status: null, series: {} };

  async function loadData() {
    const bust = '?t=' + Math.floor(Date.now() / 6e5);
    const get = (f) => fetch(CFG.dataBase + f + bust, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [acc, hist, status] = await Promise.all([get('accounts.json'), get('history.json'), get('status.json')]);
    D.accounts = (acc && acc.accounts) || [];
    D.brigades = (acc && acc.brigades) || [];
    D.snaps = ((hist && hist.snapshots) || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    D.status = status;
    D.series = {};
    for (const s of D.snaps) {
      for (const [id, v] of Object.entries(s.v || {})) {
        const S = (D.series[id] ||= {});
        for (const [m, x] of Object.entries(v)) if (x != null) (S[m] ||= []).push([s.date, x]);
      }
    }
  }
  const dates = () => D.snaps.map((s) => s.date);
  const lastDate = () => (D.snaps.length ? D.snaps[D.snaps.length - 1].date : null);
  function valueAt(id, m, date) {
    const arr = D.series[id] && D.series[id][m];
    if (!arr) return null;
    let v = null;
    for (const [d, x] of arr) { if (d <= date) v = x; else break; }
    return v;
  }
  function addDays(date, n) {
    const t = new Date(date + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
  }
  function brigadeColor(b) {
    const i = D.brigades.findIndex((x) => x.id === b);
    return (D.brigades[i] && D.brigades[i].color) || PALETTE[Math.max(0, i) % PALETTE.length];
  }

  // Filters shared by every widget.
  const defaultFilter = () => ({ group: 'ours', brigades: [], platforms: [], level: 'all', verified: true });
  function pick(f) {
    f = { ...defaultFilter(), ...(f || {}) };
    return D.accounts.filter((a) =>
      ((a.group || 'ours') === f.group || (f.group === 'ua' && a.level === 'brigade')) &&
      (!f.brigades.length || f.brigades.includes(a.brigade)) &&
      (!f.platforms.length || f.platforms.includes(a.platform)) &&
      (f.level === 'all' || a.level === f.level) &&
      (!f.verified || a.verified));
  }
  const keyOf = (a, by) => (by === 'brigade' ? a.brigade : by === 'platform' ? a.platform : by === 'unit' ? a.brigade + ' · ' + a.unit : by === 'account' ? a.id : 'Разом');
  const labelOf = (k, by) => (by === 'account' ? accLabel(D.accounts.find((a) => a.id === k)) : k);
  const accLabel = (a) => (a ? `${a.unit === 'Бригада (штаб)' ? a.brigade : a.unit} · ${a.platform}` : '');
  function colorOf(k, by, i) {
    if (by === 'brigade') return brigadeColor(k);
    if (by === 'platform') return PLATFORM_COLORS[k] || PALETTE[i % PALETTE.length];
    return PALETTE[i % PALETTE.length];
  }
  function total(accs, m, date) {
    let s = 0, n = 0;
    for (const a of accs) { const v = valueAt(a.id, m, date); if (v != null) { s += v; n++; } }
    return n ? s : null;
  }
  function buckets(bucket, periodDays) {
    const ds = dates();
    if (!ds.length) return [];
    const from = periodDays ? addDays(ds[ds.length - 1], -periodDays) : '0000';
    const keyFn = bucket === 'day' ? (d) => d
      : bucket === 'month' ? (d) => d.slice(0, 7)
      : (d) => { const t = new Date(d + 'T00:00:00Z'); const wd = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - wd); return t.toISOString().slice(0, 10); };
    const last = new Map();
    for (const d of ds) if (d >= from) last.set(keyFn(d), d);
    return [...last.values()];
  }

  // Change of a total over the last `days` days; null until history reaches back that far.
  function change(accs, m, days) {
    const d = lastDate();
    if (!d || !days) return null;
    const from = addDays(d, -days);
    if (!D.snaps.length || D.snaps[0].date > from) return null;
    let s = 0, n = 0;
    for (const a of accs) {
      const v = valueAt(a.id, m, d), p = valueAt(a.id, m, from);
      if (v != null && p != null) { s += v - p; n++; }
    }
    return n ? s : null;
  }
  const signed = (x) => (x > 0 ? '+' : x < 0 ? '−' : '±') + fmt(Math.abs(x));
  const periodWord = (days) => (days === 7 ? 'за тиждень' : days === 30 ? 'за місяць' : `за ${days} дн.`);
  function deltaEl(x, days, cls = '') {
    if (!days) return null;
    if (x == null) return cls.includes('show-none') ? el('span', { class: 'delta none ' + cls, text: 'ще немає історії' }) : null;
    return el('span', { class: 'delta ' + (x > 0 ? 'up' : x < 0 ? 'down' : 'flat') + ' ' + cls, title: `Зміна ${periodWord(days)}`, text: signed(x) });
  }
  function historyNote(days) {
    const d = lastDate();
    if (!days || !d || !D.snaps.length) return null;
    const need = Math.ceil((new Date(addDays(d, -days)) - new Date(D.snaps[0].date)) / 864e5);
    return need > 0 ? `Зміна ${periodWord(days)} з'явиться приблизно через ${need} дн. щоденних оновлень.` : null;
  }

  // ---------------------------------------------------------------- widgets
  const F_COMMON = ['title', 'group', 'brigades', 'platforms', 'level', 'verified'];
  const W = {
    kpi: {
      name: 'Число (KPI)', size: { w: 3, h: 2 }, fields: [...F_COMMON, 'metric', 'compare'],
      defaults: { title: 'Підписники', metric: 'f', compare: 7 },
      render(body, s) {
        const accs = pick(s), d = lastDate();
        const v = d ? total(accs, s.metric, d) : null;
        const prev = d ? total(accs, s.metric, addDays(d, -s.compare)) : null;
        const hasPrev = prev != null && D.snaps.some((x) => x.date <= addDays(d, -s.compare));
        const delta = hasPrev && v != null ? v - prev : null;
        body.replaceChildren(
          el('div', { class: 'kpi-num', text: short(v), title: fmt(v) }),
          el('div', { class: 'kpi-sub' },
            delta == null ? el('span', { class: 'muted', text: 'ще немає історії' })
              : el('span', {}, deltaEl(delta, s.compare), el('span', { class: 'muted', text: ' ' + periodWord(s.compare) }))),
          el('div', { class: 'kpi-foot muted', text: `${accs.length} акаунт(ів)` }));
        body.title = `${accs.length} акаунт(ів), точне значення: ${fmt(v)}`;
      },
    },
    line: {
      name: 'Графік у часі', size: { w: 12, h: 4 }, fields: [...F_COMMON, 'metric', 'groupBy', 'bucket', 'period', 'change'],
      defaults: { title: 'Підписники по тижнях', metric: 'f', groupBy: 'brigade', bucket: 'week', period: 0, change: 7 },
      render(body, s, ctx) {
        const accs = pick(s), xs = buckets(s.bucket, s.period);
        const groups = new Map();
        for (const a of accs) { const k = keyOf(a, s.groupBy); (groups.get(k) || groups.set(k, []).get(k)).push(a); }
        const sets = [...groups.entries()].sort().map(([k, g], i) => ({
          label: labelOf(k, s.groupBy), data: xs.map((d) => total(g, s.metric, d)), delta: change(g, s.metric, s.change),
          borderColor: colorOf(k, s.groupBy, i), backgroundColor: colorOf(k, s.groupBy, i),
          tension: 0, pointRadius: xs.length > 40 ? 0 : 3, spanGaps: true,
        })).filter((d) => d.data.some((v) => v != null));
        const foot = s.change ? el('div', { class: 'deltas' },
          el('span', { class: 'muted', text: 'Зміна ' + periodWord(s.change) + ':' }),
          sets.map((d) => el('span', { class: 'delta-item' }, el('i', { style: `background:${d.borderColor}` }), el('span', { text: d.label + ' ' }), deltaEl(d.delta, s.change, 'show-none')))) : null;
        chart(ctx, body, { type: 'line', data: { labels: xs.map(ddmm), datasets: sets } },
          xs.length < 2 ? 'Поки є лише один знімок. Лінія з’явиться після наступних оновлень.' : historyNote(s.change), foot);
      },
    },
    bar: {
      name: 'Стовпчики', size: { w: 6, h: 4 }, fields: [...F_COMMON, 'metric', 'groupBy', 'split', 'change'],
      defaults: { title: 'Підписники за платформами', metric: 'f', groupBy: 'platform', split: 'brigade', change: 7 },
      render(body, s, ctx) {
        const d = lastDate(), accs = pick(s).filter((a) => valueAt(a.id, s.metric, d) != null);
        const cats = [...new Set(accs.map((a) => keyOf(a, s.groupBy)))];
        const splits = s.split === 'none' ? ['Разом'] : [...new Set(accs.map((a) => keyOf(a, s.split)))].sort();
        const of = (c, sp) => accs.filter((a) => keyOf(a, s.groupBy) === c && (s.split === 'none' || keyOf(a, s.split) === sp));
        const val = (c, sp) => total(of(c, sp), s.metric, d);
        const stacked = s.split === 'platform';
        cats.sort((a, b) => (splits.reduce((t, sp) => t + (val(b, sp) || 0), 0)) - (splits.reduce((t, sp) => t + (val(a, sp) || 0), 0)));
        const sets = splits.map((sp, i) => ({
          label: sp, data: cats.map((c) => val(c, sp)),
          deltas: !s.change ? null : stacked
            ? (i === splits.length - 1 ? cats.map((c) => change(accs.filter((a) => keyOf(a, s.groupBy) === c), s.metric, s.change)) : null)
            : cats.map((c) => change(of(c, sp), s.metric, s.change)),
          backgroundColor: s.split === 'none' ? cats.map((c, j) => colorOf(c, s.groupBy, j)) : colorOf(sp, s.split, i),
          borderRadius: 3,
        }));
        chart(ctx, body, {
          type: 'bar', data: { labels: cats.map((c) => labelOf(c, s.groupBy)), datasets: sets },
          options: { indexAxis: 'y', plugins: { legend: { display: s.split !== 'none' } }, layout: { padding: { right: s.change ? 64 : 8 } },
            ...(stacked ? { scales: { x: { stacked: true }, y: { stacked: true } } } : {}) },
          plugins: s.change ? [barDeltaPlugin] : [],
          days: s.change,
        }, historyNote(s.change));
      },
    },
    ranking: {
      name: 'Рейтинг (топ)', size: { w: 6, h: 5 }, fields: [...F_COMMON, 'metric', 'rankOf', 'rankBy', 'limit', 'change'],
      defaults: { title: 'Топ акаунтів', metric: 'f', rankOf: 'account', rankBy: 'value', limit: 10, change: 7 },
      render(body, s) {
        const d = lastDate();
        const days = s.change || (s.rankBy === 'growth' ? (s.period || 30) : 0);
        const hasHist = days && D.snaps.length && D.snaps[0].date <= addDays(d, -days);
        const from = d && days ? addDays(d, -days) : null;
        let rows = pick(s).map((a) => {
          const v = valueAt(a.id, s.metric, d), p = valueAt(a.id, s.metric, from);
          return { a, v, g: hasHist && v != null && p != null ? v - p : null, label: accLabel(a), url: a.url, ours: (a.group || 'ours') === 'ours' };
        }).filter((r) => r.v != null);
        if (s.rankOf === 'brigade') {
          const m = new Map();
          for (const r of rows) {
            const b = m.get(r.a.brigade) || { a: r.a, v: 0, g: 0, gn: 0, label: r.a.brigade, url: null, ours: r.ours, parts: [] };
            b.v += r.v; if (r.g != null) { b.g += r.g; b.gn++; } b.parts.push(r.a.platform + ' ' + short(r.v));
            m.set(r.a.brigade, b);
          }
          rows = [...m.values()].map((b) => ({ ...b, g: b.gn ? b.g : null }));
        }
        const all = rows.sort((x, y) => (s.rankBy === 'growth' ? (y.g ?? -Infinity) - (x.g ?? -Infinity) : y.v - x.v));
        all.forEach((r, i) => { r.rank = i + 1; });
        rows = all.slice(0, s.limit);
        // Always show our own brigades, even when they are outside the top N.
        const pinned = s.group === 'ua' ? all.slice(s.limit).filter((r) => r.ours) : [];
        if (s.rankBy === 'growth' && rows.every((r) => r.g == null)) {
          body.replaceChildren(el('p', { class: 'muted', text: historyNote(days) || 'Приріст з\u2019явиться, коли накопичиться історія щоденних оновлень.' }));
          return;
        }
        const max = Math.max(1, ...rows.map((r) => (s.rankBy === 'growth' ? Math.abs(r.g || 0) : r.v)));
        const item = (r) => {
          const x = s.rankBy === 'growth' ? r.g : r.v;
          return el('li', { class: r.ours && s.group === 'ua' ? 'mine' : null },
            el('span', { class: 'rank-n', text: String(r.rank) }),
            el('span', { class: 'rank-name' },
              el('a', { class: r.ours ? 'ours' : null, href: r.url && /^https:\/\//.test(r.url) ? r.url : null, target: '_blank', rel: 'noopener noreferrer', text: r.label, title: r.parts ? r.parts.join(' · ') : null }),
              el('span', { class: 'rank-bar', style: `width:${(Math.abs(x || 0) / max) * 100}%;background:${r.ours ? brigadeColor(r.a.brigade) : 'var(--muted)'}` })),
            el('span', { class: 'rank-v' },
              s.rankBy === 'growth' ? deltaEl(x, days || 30) : el('span', { text: short(x) }),
              s.rankBy !== 'growth' && s.change ? deltaEl(r.g, s.change, 'small') : null));
        };
        body.replaceChildren(el('ol', { class: 'rank' }, rows.map(item),
          pinned.length ? el('li', { class: 'rank-sep', 'aria-hidden': 'true' }, el('span', { text: `… ще ${all.length - s.limit} у рейтингу` })) : null,
          pinned.map(item)));
        if (!rows.length) body.replaceChildren(el('p', { class: 'muted', text: 'Немає акаунтів за цими фільтрами.' }));
      },
    },
    table: {
      name: 'Таблиця акаунтів', size: { w: 12, h: 6 }, fields: [...F_COMMON, 'change'],
      defaults: { title: 'Усі акаунти', change: 7 },
      render(body, s) {
        const days = s.change || 7;
        const d = lastDate(), w7 = d ? addDays(d, -days) : null;
        const rows = pick(s).sort((a, b) => a.brigade.localeCompare(b.brigade) || (valueAt(b.id, 'f', d) || 0) - (valueAt(a.id, 'f', d) || 0));
        const th = (t, n) => el('th', { class: n ? 'n' : null, text: t });
        body.replaceChildren(el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' },
          el('thead', {}, el('tr', {}, th('Бригада'), th('Підрозділ'), th('Платформа'), th('Акаунт'), th('Підписники', 1), th('Зміна ' + periodWord(days), 1), th('Перегляди', 1))),
          el('tbody', {}, rows.map((a) => {
            const v = valueAt(a.id, 'f', d), p = valueAt(a.id, 'f', w7);
            const g = v != null && p != null && D.snaps.some((x) => x.date <= w7) ? v - p : null;
            const views = valueAt(a.id, 'tv', d) ?? valueAt(a.id, 'pv', d);
            return el('tr', {},
              el('td', { text: a.brigade }), el('td', { text: a.unit }), el('td', { text: a.platform }),
              el('td', {}, el('a', { href: /^https:\/\//.test(a.url) ? a.url : null, target: '_blank', rel: 'noopener noreferrer', text: a.handle }),
                a.verified ? null : el('span', { class: 'pill', text: 'не підтв.' })),
              el('td', { class: 'n', text: v == null ? 'н/д' : fmt(v) }),
              el('td', { class: 'n' }, g == null ? null : deltaEl(g, days)),
              el('td', { class: 'n', text: views == null ? '' : fmt(views) + (valueAt(a.id, 'tv', d) != null ? '' : ' / доп.') }));
          })))));
      },
    },
    status: {
      name: 'Стан збору даних', size: { w: 6, h: 4 }, fields: ['title'],
      defaults: { title: 'Стан автоматичного збору' },
      render(body) {
        const st = D.status;
        if (!st) { body.replaceChildren(el('p', { class: 'muted', text: 'Автоматичний збір ще не запускався. Поточні цифри внесено вручну.' })); return; }
        const by = {};
        for (const a of D.accounts) { const r = st.accounts[a.id]; if (!r) continue; const b = (by[a.platform] ||= { ok: 0, n: 0, err: [], manual: 0 }); if (r.manual) { b.manual++; continue; } b.n++; if (r.ok) b.ok++; else b.err.push(a.handle); }
        body.replaceChildren(
          el('p', { class: 'muted', text: `Останній запуск: ${new Date(st.at).toLocaleString('uk-UA')}. Зібрано ${st.ok} з ${st.total}.` }),
          el('ul', { class: 'status' }, Object.entries(by).map(([p, b]) =>
            b.manual && !b.n
              ? el('li', {}, el('span', { class: 'dot warn' }), el('b', { text: p }), el('span', { class: 'muted', text: ` ${b.manual} акаунт(ів) оновлюються вручну, автоматично платформа не віддає дані` }))
              : el('li', {}, el('span', { class: 'dot ' + (b.ok === b.n ? 'ok' : b.ok ? 'warn' : 'bad') }), el('b', { text: p }),
                el('span', { text: ` ${b.ok}/${b.n}` }), b.err.length ? el('span', { class: 'muted', text: ' · без даних: ' + b.err.slice(0, 8).join(', ') + (b.err.length > 8 ? ` і ще ${b.err.length - 8}` : '') }) : null))));
      },
    },
    note: {
      name: 'Нотатка', size: { w: 6, h: 2 }, fields: ['title', 'text'],
      defaults: { title: 'Нотатка', text: '' },
      render(body, s) { body.replaceChildren(el('p', { class: 'note', text: s.text || 'Порожня нотатка. Натисніть «Редагувати», потім ⚙.' })); },
    },
  };

  const barDeltaPlugin = {
    id: 'deltas',
    afterDatasetsDraw(c) {
      const { ctx } = c;
      const css = getComputedStyle(document.documentElement);
      ctx.save();
      ctx.font = '600 11px ' + css.getPropertyValue('--font');
      ctx.textBaseline = 'middle';
      c.data.datasets.forEach((ds, i) => {
        if (!ds.deltas || !c.isDatasetVisible(i)) return;
        c.getDatasetMeta(i).data.forEach((bar, j) => {
          const x = ds.deltas[j];
          if (x == null) return;
          ctx.fillStyle = css.getPropertyValue(x > 0 ? '--up' : x < 0 ? '--down' : '--muted').trim();
          ctx.fillText(signed(x), bar.x + 5, bar.y);
        });
      });
      ctx.restore();
    },
  };

  function chart(ctx, body, cfg, empty, foot) {
    if (ctx.chart) { ctx.chart.destroy(); ctx.chart = null; }
    const css = getComputedStyle(document.documentElement);
    const fg = css.getPropertyValue('--muted').trim(), grid = css.getPropertyValue('--line').trim();
    const canvas = el('canvas');
    body.replaceChildren(...[el('div', { class: 'chart-box' }, canvas), foot || null, empty ? el('p', { class: 'chart-note', text: empty }) : null].filter(Boolean));
    const o = cfg.options || {};
    const scaleCfg = { ticks: { color: fg, callback: undefined }, grid: { color: grid } };
    const valAxis = o.indexAxis === 'y' ? 'x' : 'y';
    cfg.options = {
      responsive: true, maintainAspectRatio: false, animation: false, ...o,
      interaction: { mode: 'nearest', intersect: false },
      plugins: {
        legend: { labels: { color: fg, boxWidth: 12 }, ...(o.plugins && o.plugins.legend) },
        tooltip: { callbacks: { label: (c) => {
          const dl = c.dataset.deltas && c.dataset.deltas[c.dataIndex];
          return `${c.dataset.label}: ${fmt(c.parsed[valAxis])}` + (dl != null && cfg.days ? ` (${signed(dl)} ${periodWord(cfg.days)})` : '');
        } } },
      },
      scales: {
        x: { ...scaleCfg, stacked: !!(o.scales && o.scales.x && o.scales.x.stacked), ticks: { color: fg, ...(valAxis === 'x' ? { callback: (v) => short(v) } : {}) } },
        y: { ...scaleCfg, stacked: !!(o.scales && o.scales.y && o.scales.y.stacked), beginAtZero: valAxis === 'y' ? false : undefined, ticks: { color: fg, ...(valAxis === 'y' ? { callback: (v) => short(v) } : {}) } },
      },
    };
    ctx.chart = new Chart(canvas, cfg);
  }

  // ----------------------------------------------------------- layout state
  const W_ = (type, d, settings) => ({ id: uid(), type, d, settings: { ...W[type].defaults, ...settings } });
  function defaultLayout() {
    const off = { level: 'brigade' };
    return {
      ver: LAYOUT_VER,
      active: 'overview',
      tabs: [
        { id: 'overview', name: 'Огляд', widgets: [
          W_('line', { x: 0, y: 0, w: 12, h: 4 }, { title: 'Підписники по тижнях: бригада і підрозділи', groupBy: 'unit', bucket: 'week' }),
          W_('kpi', { x: 0, y: 4, w: 3, h: 2 }, { title: '44 ОМБр · офіційні сторінки', brigades: ['44 ОМБр'], ...off }),
          W_('kpi', { x: 3, y: 4, w: 3, h: 2 }, { title: '44 ОМБр · з підрозділами', brigades: ['44 ОМБр'] }),
          W_('kpi', { x: 6, y: 4, w: 3, h: 2 }, { title: 'Telegram · разом', platforms: ['Telegram'] }),
          W_('kpi', { x: 9, y: 4, w: 3, h: 2 }, { title: 'Перегляди YouTube', platforms: ['YouTube'], metric: 'tv' }),
          W_('bar', { x: 0, y: 6, w: 6, h: 4 }, { title: 'Офіційні сторінки за платформами', ...off }),
          W_('ranking', { x: 6, y: 6, w: 6, h: 4 }, { title: 'Топ-10 акаунтів', limit: 10 }),
        ] },
        { id: 'platforms', name: 'Платформи', widgets: [
          W_('bar', { x: 0, y: 0, w: 6, h: 4 }, { title: 'Усі акаунти за платформами' }),
          W_('line', { x: 6, y: 0, w: 6, h: 4 }, { title: 'Динаміка за платформами', groupBy: 'platform' }),
          W_('kpi', { x: 0, y: 4, w: 3, h: 2 }, { title: 'Telegram · разом', platforms: ['Telegram'] }),
          W_('kpi', { x: 3, y: 4, w: 3, h: 2 }, { title: 'YouTube · разом', platforms: ['YouTube'] }),
          W_('kpi', { x: 6, y: 4, w: 3, h: 2 }, { title: 'Instagram · разом', platforms: ['Instagram'] }),
          W_('kpi', { x: 9, y: 4, w: 3, h: 2 }, { title: 'Facebook · разом', platforms: ['Facebook'] }),
          W_('kpi', { x: 0, y: 6, w: 3, h: 2 }, { title: 'Перегляди YouTube', platforms: ['YouTube'], metric: 'tv' }),
        ] },
        { id: 'units', name: 'Підрозділи', widgets: [
          W_('bar', { x: 0, y: 0, w: 12, h: 6 }, { title: 'Підписники за підрозділами', groupBy: 'unit', split: 'platform' }),
          W_('ranking', { x: 0, y: 6, w: 6, h: 5 }, { title: 'Найбільший приріст за 30 днів', rankBy: 'growth', change: 30 }),
          W_('table', { x: 6, y: 6, w: 6, h: 5 }, { title: 'Акаунти підрозділів', level: 'unit' }),
        ] },
        { id: 'ukraine', name: 'Україна: топ-20', widgets: [
          W_('ranking', { x: 0, y: 0, w: 6, h: 12 }, { title: 'Топ-20 бригад України (усі платформи)', group: 'ua', rankOf: 'brigade', limit: 20, verified: false }),
          W_('ranking', { x: 6, y: 0, w: 6, h: 12 }, { title: 'Топ-20 бригад у Telegram', group: 'ua', rankOf: 'brigade', platforms: ['Telegram'], limit: 20, verified: false }),
          W_('ranking', { x: 0, y: 12, w: 6, h: 12 }, { title: 'Топ-20 бригад на YouTube', group: 'ua', rankOf: 'brigade', platforms: ['YouTube'], limit: 20, verified: false }),
          W_('ranking', { x: 6, y: 12, w: 6, h: 12 }, { title: 'Найбільший приріст за 30 днів', group: 'ua', rankOf: 'brigade', rankBy: 'growth', change: 30, limit: 20, verified: false }),
        ] },
        { id: 'all', name: 'Таблиця', widgets: [
          W_('table', { x: 0, y: 0, w: 12, h: 8 }, { title: 'Усі акаунти', verified: false }),
          W_('status', { x: 0, y: 8, w: 6, h: 4 }, {}),
        ] },
      ],
    };
  }
  let S;
  function loadLayout() {
    try {
      const x = JSON.parse(localStorage.getItem(STORE));
      if (x && Array.isArray(x.tabs) && x.tabs.length) {
        if ((x.ver || 1) < 4) {
          // v4: the dashboard moved to 44 ОМБр; saved layouts still point at the old brigades.
          return defaultLayout();
        }
        if ((x.ver || 1) < LAYOUT_VER) {
          // v2: the Ukraine tab got real widgets; replace the old empty one.
          const fresh = defaultLayout().tabs.find((t) => t.id === 'ukraine');
          const i = x.tabs.findIndex((t) => t.id === 'ukraine');
          if (i >= 0) x.tabs[i] = fresh; else x.tabs.push(fresh);
          x.ver = LAYOUT_VER;
        }
        for (const t of x.tabs) for (const w of t.widgets || []) {
          if (w.type === 'ranking' && w.settings && w.settings.change == null && w.settings.period) w.settings.change = w.settings.period;
        }
        return x;
      }
    } catch (e) { /* fall through */ }
    return defaultLayout();
  }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) { /* private mode */ } }
  const tab = () => S.tabs.find((t) => t.id === S.active) || S.tabs[0];

  // ------------------------------------------------------------- rendering
  let grid = null, mode = null, editing = false;
  const ctxs = new Map();
  const modeNow = () => (window.innerWidth < 720 ? 'm' : 'd');

  function renderTabs() {
    const nav = $('#tabs');
    nav.replaceChildren(...S.tabs.map((t) => el('button', {
      class: 'tab' + (t.id === tab().id ? ' on' : ''), text: t.name, 'aria-current': t.id === tab().id ? 'page' : null,
      onclick: () => { S.active = t.id; save(); renderTabs(); renderGrid(); },
    })));
  }

  function renderGrid() {
    for (const c of ctxs.values()) if (c.chart) c.chart.destroy();
    ctxs.clear();
    if (grid) { grid.destroy(false); }
    const host = $('#grid');
    host.replaceChildren();
    mode = modeNow();
    grid = GridStack.init({
      column: mode === 'm' ? 4 : 12, cellHeight: mode === 'm' ? 64 : 72, margin: 6,
      staticGrid: !editing, float: false, animate: false, columnOpts: null,
      draggable: { handle: '.w-head' }, resizable: { handles: 'se' },
    }, host);
    const ws = tab().widgets;
    const ordered = mode === 'm' && ws.some((w) => !w.m) ? ws.slice().sort((a, b) => a.d.y - b.d.y || a.d.x - b.d.x) : ws;
    grid.batchUpdate();
    for (const w of ordered) addWidgetEl(w);
    grid.batchUpdate(false);
    grid.on('change', (e, items) => {
      for (const n of items || []) {
        const w = tab().widgets.find((x) => x.id === n.id);
        if (w) w[mode] = { x: n.x, y: n.y, w: n.w, h: n.h };
      }
      save();
    });
    if (!ws.length) host.append(el('p', { class: 'empty', text: 'Вкладка порожня. Натисніть «Редагувати», потім «+ Віджет».' }));
  }

  const P_SHORT = { Facebook: 'FB', Instagram: 'IG', Telegram: 'TG', YouTube: 'YT', TikTok: 'TT', Threads: 'Th', X: 'X' };
  function filterChips(w) {
    const s = { ...W[w.type].defaults, ...defaultFilter(), ...w.settings };
    if (!W[w.type].fields.includes('platforms')) return null;
    const chips = [];
    if (s.platforms && s.platforms.length) {
      for (const p of s.platforms) chips.push(el('span', { class: 'chip plat', style: `--c:${PLATFORM_COLORS[p] || 'var(--muted)'}`, title: p, text: P_SHORT[p] || p }));
    } else chips.push(el('span', { class: 'chip', text: 'Усі платформи' }));
    if (s.group === 'ua') chips.push(el('span', { class: 'chip', text: 'Бригади України' }));
    if (s.brigades && s.brigades.length) chips.push(el('span', { class: 'chip', text: s.brigades.join(', ') }));
    if (s.level === 'brigade') chips.push(el('span', { class: 'chip', text: 'Офіційні сторінки' }));
    if (s.level === 'unit') chips.push(el('span', { class: 'chip', text: 'Підрозділи' }));
    if (W[w.type].fields.includes('metric') && s.metric && s.metric !== 'f') chips.push(el('span', { class: 'chip', text: METRICS[s.metric] }));
    if (W[w.type].fields.includes('period') && s.period) chips.push(el('span', { class: 'chip', text: 'Період ' + s.period + ' дн.' }));
    const ch = W[w.type].fields.includes('change') ? s.change : W[w.type].fields.includes('compare') ? s.compare : 0;
    if (ch) chips.push(el('span', { class: 'chip', text: 'Зміна ' + periodWord(ch) }));
    return el('div', { class: 'w-chips', 'aria-label': 'Активні фільтри' }, chips);
  }

  function mobileSize(w) { return { w: w.d.w <= 4 ? 2 : 4, h: w.d.h }; }

  function addWidgetEl(w) {
    const pos = mode === 'm' ? (w.m || mobileSize(w)) : w.d;
    const item = el('div', { class: 'grid-stack-item', 'gs-id': w.id, 'gs-w': pos.w, 'gs-h': pos.h,
      'gs-x': pos.x ?? null, 'gs-y': pos.y ?? null, 'gs-auto-position': pos.x == null ? 'true' : null, 'gs-min-w': 1, 'gs-min-h': 2 });
    const body = el('div', { class: 'w-body' });
    const content = el('div', { class: 'grid-stack-item-content w' },
      el('div', { class: 'w-head' },
        el('span', { class: 'w-title', text: w.settings.title || W[w.type].name }),
        el('span', { class: 'w-tools' },
          el('button', { class: 'w-btn', 'aria-label': 'Налаштувати', text: '⚙', onclick: () => editWidget(w) }),
          el('button', { class: 'w-btn', 'aria-label': 'Видалити', text: '✕', onclick: () => removeWidget(w) }))),
      filterChips(w),
      body);
    item.append(content);
    $('#grid').append(item);
    grid.makeWidget(item);
    const ctx = { chart: null, body, w };
    ctxs.set(w.id, ctx);
    drawWidget(ctx);
  }

  function drawWidget(ctx) {
    try { W[ctx.w.type].render(ctx.body, { ...W[ctx.w.type].defaults, ...defaultFilter(), ...ctx.w.settings }, ctx); }
    catch (e) { console.error(e); ctx.body.replaceChildren(el('p', { class: 'down', text: 'Віджет не намалювався: ' + e.message })); }
  }

  function removeWidget(w) {
    const t = tab();
    t.widgets = t.widgets.filter((x) => x.id !== w.id);
    save(); renderGrid();
  }

  // --------------------------------------------------------------- dialogs
  function field(name, s) {
    const opt = (v, t, cur) => el('option', { value: v, text: t, selected: String(cur) === String(v) });
    const sel = (label, opts) => el('label', { class: 'fld' }, el('span', { text: label }),
      el('select', { name }, opts.map(([v, t]) => opt(v, t, s[name]))));
    const multi = (label, items, hint) => el('fieldset', { class: 'fld' }, el('legend', { text: label }),
      el('div', { class: 'checks' }, items.map((v) => el('label', { class: 'chk' },
        el('input', { type: 'checkbox', name, value: v, checked: (s[name] || []).includes(v) }), el('span', { text: v })))),
      el('small', { class: 'muted', text: hint }));
    switch (name) {
      case 'title': return el('label', { class: 'fld' }, el('span', { text: 'Назва' }), el('input', { name, value: s.title || '' }));
      case 'text': return el('label', { class: 'fld' }, el('span', { text: 'Текст' }), el('textarea', { name, rows: 4, text: s.text || '' }));
      case 'group': return sel('Набір акаунтів', [['ours', '44 ОМБр'], ['ua', 'Бригади України (топ)']]);
      case 'brigades': return multi('Бригади', [...new Set(D.accounts.filter((a) => (a.group || 'ours') === (s.group || 'ours')).map((a) => a.brigade))], 'Нічого не вибрано = усі');
      case 'platforms': return multi('Платформи', PLATFORMS, 'Нічого не вибрано = усі');
      case 'level': return sel('Які сторінки', [['all', 'Бригада і підрозділи'], ['brigade', 'Лише офіційні сторінки бригади'], ['unit', 'Лише підрозділи']]);
      case 'verified': return el('label', { class: 'chk' }, el('input', { type: 'checkbox', name, checked: !!s.verified }), el('span', { text: 'Лише підтверджені акаунти' }));
      case 'metric': return sel('Показник', Object.entries(METRICS));
      case 'compare': return sel('Показувати зміну', [[7, 'За тиждень'], [30, 'За місяць'], [90, 'За 3 місяці']]);
      case 'groupBy': return sel('Групувати за', [['brigade', 'Бригадою'], ['platform', 'Платформою'], ['unit', 'Підрозділом'], ['account', 'Акаунтом'], ['none', 'Разом однією лінією']]);
      case 'split': return sel('Колір / розбивка', [['brigade', 'За бригадою'], ['platform', 'За платформою'], ['none', 'Без розбивки']]);
      case 'bucket': return sel('Крок', [['day', 'День'], ['week', 'Тиждень'], ['month', 'Місяць']]);
      case 'period': return sel('Період', [[0, 'Увесь час'], [30, '30 днів'], [90, '90 днів'], [365, 'Рік']]);
      case 'rankOf': return sel('Що рейтингувати', [['account', 'Окремі акаунти'], ['brigade', 'Бригади (сума акаунтів)']]);
      case 'change': return sel('Показувати зміну', [[0, 'Не показувати'], [7, 'За тиждень'], [30, 'За місяць'], [90, 'За 3 місяці']]);
      case 'rankBy': return sel('Сортувати за', [['value', 'Кількістю'], ['growth', 'Приростом за період']]);
      case 'limit': return sel('Скільки показати', [[5, '5'], [10, '10'], [20, '20'], [50, '50']]);
      default: return null;
    }
  }
  function readForm(form, fields, s) {
    const out = { ...s };
    for (const f of fields) {
      if (['brigades', 'platforms'].includes(f)) out[f] = [...form.querySelectorAll(`input[name="${f}"]:checked`)].map((i) => i.value);
      else if (f === 'verified') out[f] = form.querySelector('input[name="verified"]').checked;
      else { const i = form.querySelector(`[name="${f}"]`); if (i) out[f] = ['compare', 'period', 'limit', 'change'].includes(f) ? +i.value : i.value; }
    }
    return out;
  }
  function openDialog(title, nodes, okText = 'Зберегти') {
    const dlg = $('#dlg');
    $('#dlg-title').textContent = title;
    $('#dlg-ok').textContent = okText;
    $('#dlg-body').replaceChildren(...nodes);
    dlg.returnValue = '';
    dlg.showModal();
    return new Promise((res) => dlg.addEventListener('close', () => res(dlg.returnValue === 'ok'), { once: true }));
  }
  async function editWidget(w) {
    const s = { ...W[w.type].defaults, ...defaultFilter(), ...w.settings };
    const fields = W[w.type].fields;
    if (await openDialog(W[w.type].name, fields.map((f) => field(f, s)))) {
      w.settings = readForm($('#dlg-form'), fields, s);
      save(); renderGrid();
    }
  }
  async function addWidget() {
    const types = Object.entries(W);
    const pickEl = el('div', { class: 'type-list' }, types.map(([k, t], i) => el('label', { class: 'type' },
      el('input', { type: 'radio', name: 'wtype', value: k, checked: i === 0 }), el('span', { text: t.name }))));
    if (!(await openDialog('Додати віджет', [pickEl], 'Далі'))) return;
    const type = $('input[name="wtype"]:checked').value;
    const w = { id: uid(), type, settings: { ...W[type].defaults }, d: { ...W[type].size } };
    tab().widgets.push(w);
    save(); renderGrid();
    editWidget(w);
  }
  async function textDialog(title, value, label) {
    const ta = el('textarea', { rows: 8, class: 'mono', text: value || '' });
    const ok = await openDialog(title, [el('label', { class: 'fld' }, el('span', { text: label }), ta)], 'Готово');
    return ok ? ta.value : null;
  }

  // ------------------------------------------------------------------ menu
  async function menuAction(act) {
    $('#menu').hidden = true;
    const t = tab();
    if (act === 'tab-add') {
      const name = await textDialog('Нова вкладка', '', 'Назва');
      if (name && name.trim()) { const nt = { id: uid(), name: name.trim(), widgets: [] }; S.tabs.push(nt); S.active = nt.id; }
    } else if (act === 'tab-rename') {
      const name = await textDialog('Перейменувати вкладку', t.name, 'Назва');
      if (name && name.trim()) t.name = name.trim();
    } else if (act === 'tab-delete') {
      if (S.tabs.length > 1 && await openDialog('Видалити вкладку «' + t.name + '»?', [el('p', { text: 'Віджети цієї вкладки зникнуть з цього пристрою.' })], 'Видалити')) {
        S.tabs = S.tabs.filter((x) => x !== t); S.active = S.tabs[0].id;
      }
    } else if (act === 'export') {
      const txt = JSON.stringify(S);
      try { await navigator.clipboard.writeText(txt); toast('Макет скопійовано. Відкрийте сайт на іншому пристрої: ⋯ → Вставити макет.'); }
      catch (e) { await textDialog('Скопіюйте цей текст', txt, 'Макет'); }
    } else if (act === 'import') {
      const txt = await textDialog('Вставити макет', '', 'Вставте текст макета з іншого пристрою');
      if (txt) { try { const x = JSON.parse(txt); if (!Array.isArray(x.tabs)) throw 0; S = x; toast('Макет застосовано.'); } catch (e) { toast('Не вдалося прочитати макет.'); } }
    } else if (act === 'reset') {
      if (await openDialog('Повернути макет за замовчуванням?', [el('p', { text: 'Ваші вкладки й віджети на цьому пристрої буде замінено стандартними.' })], 'Повернути')) S = defaultLayout();
    }
    save(); renderTabs(); renderGrid();
  }
  function toast(msg) {
    const t = el('div', { class: 'toast', role: 'status', text: msg });
    document.body.append(t); setTimeout(() => t.remove(), 3500);
  }
  function setEditing(on) {
    editing = on;
    document.body.classList.toggle('editing', on);
    $('#btn-edit').textContent = on ? 'Готово' : 'Редагувати';
    $('#btn-edit').setAttribute('aria-pressed', String(on));
    $('#btn-add').hidden = !on;
    if (grid) grid.setStatic(!on);
  }

  // ------------------------------------------------------------------ gate
  async function gate() {
    const a = CFG.auth;
    if (!a || a.type !== 'password') return true;
    const key = 'pulse.auth';
    try { if (localStorage.getItem(key) === a.hash) return true; } catch (e) { /* ignore */ }
    const g = $('#gate'); g.hidden = false;
    return new Promise((res) => {
      const inp = el('input', { type: 'password', autocomplete: 'current-password', 'aria-label': 'Пароль' });
      const f = el('form', { class: 'gate-form' }, el('p', { text: 'Введіть пароль' }), inp, el('button', { class: 'btn primary', text: 'Увійти' }));
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(inp.value));
        const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
        if (hex === a.hash) { try { localStorage.setItem(key, hex); } catch (err) { /* ignore */ } g.hidden = true; res(true); }
        else inp.value = '';
      });
      g.replaceChildren(f);
    });
  }

  // ------------------------------------------------------------------ boot
  async function boot() {
    await gate();
    S = loadLayout();
    await loadData();
    const ld = lastDate();
    $('#meta').textContent = ld
      ? `Дані на ${new Date(ld + 'T00:00:00Z').toLocaleDateString('uk-UA', { timeZone: 'UTC' })} · знімків: ${D.snaps.length} · акаунтів: ${D.accounts.length}`
      : 'Даних ще немає.';
    renderTabs(); renderGrid();
    $('#btn-edit').addEventListener('click', () => setEditing(!editing));
    $('#btn-add').addEventListener('click', addWidget);
    $('#btn-menu').addEventListener('click', (e) => { e.stopPropagation(); $('#menu').hidden = !$('#menu').hidden; });
    $('#menu').addEventListener('click', (e) => { const b = e.target.closest('button[data-act]'); if (b) menuAction(b.dataset.act); });
    document.addEventListener('click', (e) => { if (!e.target.closest('#menu')) $('#menu').hidden = true; });
    let rt;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (modeNow() !== mode) renderGrid(); }, 200); });
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => renderGrid());
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState === 'visible' && !editing) { const n = D.snaps.length; await loadData(); if (D.snaps.length !== n) renderGrid(); }
    });
  }
  boot();
})();
