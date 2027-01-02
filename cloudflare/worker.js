// Passphrase gate in front of the whole site. Nothing is served without a valid
// cookie. The phrase lives only in the Cloudflare secret PASSPHRASE; changing it
// signs every device out.
const COOKIE = '__Host-pulse';
const MAX_AGE = 400 * 24 * 3600; // longest cookie life browsers allow
const RENEW_AFTER = 24 * 3600;
const MIN_LENGTH = 16;

const enc = new TextEncoder();
const normalize = (s) => String(s || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
const hmacKey = (secret) => crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (s) => new Uint8Array((s.match(/../g) || []).map((h) => parseInt(h, 16)));

async function makeCookie(key) {
  const issued = String(Math.floor(Date.now() / 1000));
  const sig = toHex(await crypto.subtle.sign('HMAC', key, enc.encode('session:' + issued)));
  return `${COOKIE}=${issued}.${sig}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
}

// Age of a valid session in seconds, or null.
async function sessionAge(request, key) {
  const m = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)__Host-pulse=(\d{1,12})\.([0-9a-f]{64})(?:;|$)/);
  if (!m) return null;
  const age = Math.floor(Date.now() / 1000) - Number(m[1]);
  if (age < 0 || age > MAX_AGE) return null;
  return (await crypto.subtle.verify('HMAC', key, fromHex(m[2]), enc.encode('session:' + m[1]))) ? age : null;
}

async function samePhrase(key, a, b) {
  return crypto.subtle.verify('HMAC', key, await crypto.subtle.sign('HMAC', key, enc.encode('phrase:' + a)), enc.encode('phrase:' + b));
}

function page(status, message, withForm = true) {
  const form = withForm
    ? '<form method="post" action="/login"><label for="p">Кодова фраза</label><input id="p" name="phrase" type="password" autocomplete="current-password" required autofocus><button>Увійти</button></form>'
    : '';
  return new Response(`<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow, noarchive"><title>Вхід</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0f14;color:#e6edf3;font:16px/1.5 system-ui,sans-serif}
main{width:min(320px,86vw)}form{display:grid;gap:12px}input,button{font:inherit;padding:12px 14px;border-radius:12px;border:1px solid #2b3644;background:#141b24;color:inherit}
button{background:#2f6fed;border-color:#2f6fed;color:#fff;cursor:pointer}p{color:#ffb4a8}</style></head><body><main>${message ? `<p role="alert">${message}</p>` : ''}${form}</main></body></html>`, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}

async function login(request, env, secret, key) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (env.LOGIN_LIMIT && !(await env.LOGIN_LIMIT.limit({ key: ip })).success) {
    return page(429, 'Забагато спроб. Зачекайте хвилину.');
  }
  let phrase = '';
  try { phrase = normalize((await request.formData()).get('phrase')); } catch (e) { /* not a form */ }
  if (!(await samePhrase(key, phrase, secret))) return page(401, 'Фраза не підійшла.');
  return new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': await makeCookie(key) } });
}

async function handle(request, env) {
  const secret = normalize(env.PASSPHRASE);
  // Fail closed: no phrase, or one that is easy to guess, means no access at all.
  if (secret.length < MIN_LENGTH) return page(503, `Вхід ще не налаштовано: потрібна фраза від ${MIN_LENGTH} символів.`, false);
  const key = await hmacKey(secret);
  const url = new URL(request.url);
  if (url.pathname === '/login' && request.method === 'POST') return login(request, env, secret, key);
  const age = await sessionAge(request, key);
  if (age === null) return page(401, '');
  if (url.pathname === '/login') return new Response(null, { status: 303, headers: { Location: '/' } });
  const asset = await env.ASSETS.fetch(request);
  const res = new Response(asset.body, asset); // copy, so headers can be changed
  if (age > RENEW_AFTER) res.headers.append('Set-Cookie', await makeCookie(key));
  return res;
}

export default {
  async fetch(request, env) {
    const res = await handle(request, env);
    res.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.headers.set('Cache-Control', 'private, no-cache');
    res.headers.set('Referrer-Policy', 'no-referrer');
    res.headers.set('X-Content-Type-Options', 'nosniff');
    return res;
  },
};
