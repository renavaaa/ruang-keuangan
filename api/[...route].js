// Single self-contained Vercel Node function for Ruang.
// Routes: /api/auth/login, /api/auth/callback, /api/auth/session,
//         /api/auth/logout, /api/google
// No imports from other project folders, so only this file needs deploying.
const crypto = require('node:crypto');

function env(name) {
  const v = process.env[name];
  if (!v) throw new Error('Konfigurasi server belum lengkap: ' + name);
  return v;
}
const origin = () => new URL(env('APP_ORIGIN')).origin;

function encrypt(value) {
  const key = Buffer.from(env('TOKEN_ENCRYPTION_KEY'), 'hex');
  if (key.length !== 32) throw new Error('Kunci enkripsi tidak valid');
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  return [iv, c.update(value, 'utf8'), c.final(), c.getAuthTag()]
    .map(b => b.toString('base64url')).join('.');
}
function decrypt(value) {
  const [iv, data, end, tag] = value.split('.').map(s => Buffer.from(s, 'base64url'));
  const c = crypto.createDecipheriv('aes-256-gcm', Buffer.from(env('TOKEN_ENCRYPTION_KEY'), 'hex'), iv);
  c.setAuthTag(tag);
  return Buffer.concat([c.update(Buffer.concat([data, end])), c.final()]).toString();
}
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const random = () => crypto.randomBytes(32).toString('base64url');

function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').filter(s => s.includes('=')).map(s => {
    const i = s.indexOf('=');
    return [s.slice(0, i).trim(), s.slice(i + 1)];
  }));
}
function cookie(name, value, seconds) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`;
}
function json(res, status, data, cache = 'no-store') {
  res.setHeader('Cache-Control', cache);
  res.status(status).json(data);
}

async function db(path, method = 'GET', body, prefer) {
  const r = await fetch(env('SUPABASE_URL') + '/rest/v1/' + path, {
    method,
    headers: {
      apikey: env('SUPABASE_SERVER_KEY'),
      Authorization: 'Bearer ' + env('SUPABASE_SERVER_KEY'),
      'Content-Type': 'application/json',
      ...(prefer ? { Prefer: prefer } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!r.ok) throw new Error('Database sesi tidak dapat diakses');
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

async function currentUser(req) {
  const token = cookies(req)['__Host-ruang'];
  if (!token) return null;
  const now = encodeURIComponent(new Date().toISOString());
  const rows = await db('app_sessions?token_hash=eq.' + hash(token) + '&expires_at=gt.' + now + '&select=google_sub');
  if (!rows || !rows.length) return null;
  const users = await db('google_connections?google_sub=eq.' + encodeURIComponent(rows[0].google_sub) + '&select=*');
  return (users && users[0]) || null;
}

function requirePost(req) {
  if (req.method !== 'POST') { const e = new Error('Metode tidak diizinkan'); e.status = 405; throw e; }
  if (req.headers.origin !== origin()) { const e = new Error('Asal permintaan tidak diizinkan'); e.status = 403; throw e; }
}

async function accessToken(user) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: env('GOOGLE_CLIENT_ID'),
      client_secret: env('GOOGLE_CLIENT_SECRET'),
      refresh_token: decrypt(user.refresh_token_encrypted),
      grant_type: 'refresh_token',
    }),
  });
  const d = await r.json();
  if (!r.ok) { const e = new Error('Izin Google perlu diperbarui. Hubungkan Google lagi.'); e.status = 401; throw e; }
  return d.access_token;
}

function allowedGoogle(url, method) {
  if (url.username || url.password) return false;
  if (url.origin === 'https://www.googleapis.com') {
    return (method === 'GET' && url.pathname === '/drive/v3/files') ||
           (method === 'PATCH' && /^\/drive\/v3\/files\/[\w-]+$/.test(url.pathname));
  }
  if (url.origin !== 'https://sheets.googleapis.com') return false;
  if (method === 'POST' && url.pathname === '/v4/spreadsheets') return true;
  return /^\/v4\/spreadsheets\/[\w-]+(?:\/values\/[^/]+|:batchUpdate)$/.test(url.pathname) &&
    ((method === 'GET' && url.pathname.includes('/values/')) ||
     (method === 'POST' && url.pathname.endsWith(':batchUpdate')));
}

async function login(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan' });
  const state = random();
  const verifier = random();
  const payload = encrypt(JSON.stringify({ state, verifier, expires: Date.now() + 600000 }));
  res.setHeader('Set-Cookie', cookie('__Host-ruang-oauth', payload, 600));
  const q = new URLSearchParams({
    client_id: env('GOOGLE_CLIENT_ID'),
    redirect_uri: env('GOOGLE_REDIRECT_URI'),
    response_type: 'code',
    scope: 'openid email https://www.googleapis.com/auth/drive.file',
    state,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'consent select_account',
  });
  res.redirect(302, 'https://accounts.google.com/o/oauth2/v2/auth?' + q);
}

async function callback(req, res) {
  const q = new URL(req.url, origin()).searchParams;
  const saved = cookies(req)['__Host-ruang-oauth'];
  if (!saved) return json(res, 400, { error: 'Sesi login tidak ditemukan. Buka aplikasi dan ulangi login.' });
  const flow = JSON.parse(decrypt(saved));
  if (flow.expires < Date.now() || q.get('state') !== flow.state) {
    return json(res, 400, { error: 'Sesi login tidak valid atau kedaluwarsa.' });
  }
  if (q.has('error')) {
    res.setHeader('Set-Cookie', cookie('__Host-ruang-oauth', '', 0));
    return res.redirect(302, origin() + '/?auth=cancelled');
  }
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code: q.get('code') || '',
      client_id: env('GOOGLE_CLIENT_ID'),
      client_secret: env('GOOGLE_CLIENT_SECRET'),
      redirect_uri: env('GOOGLE_REDIRECT_URI'),
      grant_type: 'authorization_code',
      code_verifier: flow.verifier,
    }),
  });
  const token = await r.json();
  if (!r.ok) throw new Error('Pertukaran token Google gagal');
  // Identity comes from Google's authenticated userinfo endpoint, not browser input.
  const info = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: 'Bearer ' + token.access_token },
  });
  const user = await info.json();
  if (!info.ok || !user.sub || !user.email_verified) throw new Error('Validasi identitas Google gagal');
  const existing = await db('google_connections?google_sub=eq.' + encodeURIComponent(user.sub) + '&select=*');
  const encrypted = token.refresh_token ? encrypt(token.refresh_token) : existing && existing[0] && existing[0].refresh_token_encrypted;
  if (!encrypted) throw new Error('Izin offline Google tidak diberikan');
  await db('google_connections?on_conflict=google_sub', 'POST', {
    google_sub: user.sub,
    email: user.email,
    refresh_token_encrypted: encrypted,
    spreadsheet_id: (existing && existing[0] && existing[0].spreadsheet_id) || null,
    updated_at: new Date().toISOString(),
  }, 'resolution=merge-duplicates');
  const sessionToken = random();
  const days = Math.min(90, Math.max(1, Number(process.env.SESSION_DAYS) || 30));
  const seconds = days * 86400;
  await db('app_sessions', 'POST', {
    token_hash: hash(sessionToken),
    google_sub: user.sub,
    expires_at: new Date(Date.now() + seconds * 1000).toISOString(),
  });
  res.setHeader('Set-Cookie', [cookie('__Host-ruang', sessionToken, seconds), cookie('__Host-ruang-oauth', '', 0)]);
  res.redirect(302, origin() + '/');
}

async function sessionRoute(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan' });
  const user = await currentUser(req);
  json(res, 200, user ? { authenticated: true, email: user.email } : { authenticated: false });
}

async function logout(req, res) {
  requirePost(req);
  const token = cookies(req)['__Host-ruang'];
  if (token) await db('app_sessions?token_hash=eq.' + hash(token), 'DELETE');
  res.setHeader('Set-Cookie', cookie('__Host-ruang', '', 0));
  json(res, 200, { ok: true });
}

async function googleRoute(req, res) {
  requirePost(req);
  const user = await currentUser(req);
  if (!user) return json(res, 401, { error: 'Sesi berakhir. Masuk Google lagi.' });
  const payload = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
  const { url: address, method = 'GET', body } = payload;
  let url;
  try { url = new URL(address); } catch { return json(res, 400, { error: 'Alamat API tidak valid' }); }
  if (!allowedGoogle(url, method)) return json(res, 403, { error: 'Operasi API tidak diizinkan' });
  const access = await accessToken(user);
  const r = await fetch(url, {
    method,
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await r.json();
  json(res, r.status, data);
}

// Live IDX quotes via Yahoo Finance. The browser cannot call Yahoo directly
// because the chart response has no CORS header, so we proxy it here.
const quoteCache = new Map();
const QUOTE_TTL = 45000;
const QUOTE_LIMIT = 200;
const quoteLimits = new Map();

// Per-user hourly cap so signed-in accounts cannot be used as a free quote proxy.
function quoteAllowed(sub) {
  const now = Date.now();
  const recent = (quoteLimits.get(sub) || []).filter(t => now - t < 3600000);
  if (recent.length >= 120) return false;
  recent.push(now);
  quoteLimits.set(sub, recent);
  return true;
}

// Accepts 4-letter IDX codes and ^ indices, upper-cased, deduplicated, max 20.
function parseTickers(raw) {
  return [...new Set(String(raw || '').split(',').map(s => s.trim().toUpperCase())
    .filter(s => /^[A-Z]{4}$/.test(s) || /^\^[A-Z0-9]{2,10}$/.test(s)))].slice(0, 20);
}

function quoteSymbol(ticker) {
  return ticker.startsWith('^') ? ticker : ticker + '.JK';
}

function parseQuote(ticker, payload) {
  const meta = payload && payload.chart && payload.chart.result && payload.chart.result[0] && payload.chart.result[0].meta;
  const price = Number(meta && meta.regularMarketPrice);
  if (!Number.isFinite(price) || price <= 0) throw new Error('Harga ' + ticker + ' tidak tersedia');
  const previousClose = Number(meta.chartPreviousClose ?? meta.previousClose);
  const hasPrevious = Number.isFinite(previousClose) && previousClose > 0;
  return {
    ticker,
    price,
    previousClose: hasPrevious ? previousClose : null,
    change: hasPrevious ? price - previousClose : null,
    changePercent: hasPrevious ? (price - previousClose) / previousClose * 100 : null,
    currency: meta.currency || null,
    exchange: meta.exchangeName || null,
    name: meta.shortName || null,
  };
}

async function fetchQuote(ticker) {
  const symbol = quoteSymbol(ticker);
  const endpoint = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(symbol) + '?interval=1d&range=5d';
  const r = await fetch(endpoint, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Ruang/1.0)', Accept: 'application/json' },
    signal: AbortSignal.timeout(6000),
  });
  if (!r.ok) throw new Error('Harga ' + ticker + ' tidak tersedia');
  return parseQuote(ticker, await r.json());
}

async function quoteFor(ticker) {
  const hit = quoteCache.get(ticker);
  if (hit && Date.now() - hit.at < QUOTE_TTL) return hit.value;
  let value;
  try {
    value = await fetchQuote(ticker);
  } catch (e) {
    value = { ticker, error: e.name === 'TimeoutError' ? 'Waktu permintaan harga habis' : 'Harga tidak tersedia' };
  }
  if (quoteCache.size >= QUOTE_LIMIT) quoteCache.delete(quoteCache.keys().next().value);
  quoteCache.set(ticker, { at: Date.now(), value });
  return value;
}

async function quotesRoute(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan' });
  const user = await currentUser(req);
  if (!user) return json(res, 401, { error: 'Harga live perlu login Google. Hubungkan Google dulu.' });
  if (!quoteAllowed(user.google_sub)) return json(res, 429, { error: 'Terlalu banyak permintaan harga. Coba lagi nanti.' });
  const raw = new URL(req.url, origin()).searchParams.get('tickers') || '';
  const tickers = parseTickers(raw);
  if (!tickers.length) return json(res, 400, { error: 'Kode saham tidak valid' });
  const prices = await Promise.all(tickers.map(quoteFor));
  // Private so the CDN never serves quotes to requests without a session.
  json(res, 200, { fetchedAt: new Date().toISOString(), prices }, 'private, max-age=30');
}

// Mentor AI via Gemini. The key stays on the server; only signed-in users can call it.
// Model can be overridden with the GEMINI_MODEL env var when Google retires one.
const MENTOR_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const mentorLimits = new Map();

const MENTOR_SYSTEM = [
  'Kamu adalah "Mentor Ruang", asisten keuangan pribadi berbahasa Indonesia.',
  'Gaya: ringkas, padat, langsung ke angka dan langkah konkret. Maksimal 4 kalimat atau 3 poin.',
  'Selalu tulis nominal dalam Rupiah (contoh: Rp1.250.000).',
  'Gunakan hanya angka dari DATA PENGGUNA di bawah; jangan mengarang data. Jika data kurang, tanyakan satu hal paling penting.',
  'Kamu bukan penasihat investasi berlisensi: jangan menjanjikan keuntungan dan sebutkan risiko singkat bila membahas saham.',
].join(' ');

function mentorAllowed(sub) {
  const now = Date.now();
  const recent = (mentorLimits.get(sub) || []).filter(t => now - t < 3600000);
  if (recent.length >= 30) return false;
  recent.push(now);
  mentorLimits.set(sub, recent);
  return true;
}

async function mentorRoute(req, res) {
  requirePost(req);
  const user = await currentUser(req);
  if (!user) return json(res, 401, { error: 'Mentor AI perlu login Google. Hubungkan Google dulu.' });
  if (!process.env.GEMINI_API_KEY) return json(res, 503, { error: 'Mentor AI belum dikonfigurasi di server.' });
  if (!mentorAllowed(user.google_sub)) return json(res, 429, { error: 'Terlalu banyak permintaan. Coba lagi beberapa menit lagi.' });
  const payload = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
  const contents = (Array.isArray(payload.messages) ? payload.messages.slice(-12) : [])
    .filter(m => m && typeof m.text === 'string' && m.text.trim())
    .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text.slice(0, 2000) }] }));
  if (!contents.length || contents[contents.length - 1].role !== 'user') return json(res, 400, { error: 'Pesan tidak valid' });
  const context = typeof payload.context === 'string' ? payload.context.slice(0, 4000) : '';
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + MENTOR_MODEL + ':generateContent?key=' + process.env.GEMINI_API_KEY, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: context ? MENTOR_SYSTEM + '\n\nDATA PENGGUNA SAAT INI:\n' + context : MENTOR_SYSTEM }] },
      contents,
      generationConfig: { temperature: 0.4, maxOutputTokens: 700 },
    }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) return json(res, r.status === 429 ? 429 : 502, { error: (data && data.error && data.error.message) || 'Layanan AI sedang tidak tersedia. Coba lagi.' });
  const text = ((data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || []).map(p => p.text).filter(Boolean).join('\n').trim();
  if (!text) return json(res, 502, { error: 'AI tidak memberi jawaban. Coba ubah pertanyaanmu.' });
  json(res, 200, { reply: text });
}

const routes = {
  'auth/login': login,
  'auth/callback': callback,
  'auth/session': sessionRoute,
  'auth/logout': logout,
  'google': googleRoute,
  'quotes': quotesRoute,
  'mentor': mentorRoute,
};

async function router(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const path = new URL(req.url, origin()).pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');
    const handler = routes[path];
    if (!handler) return json(res, 404, { error: 'Endpoint tidak ditemukan' });
    await handler(req, res);
  } catch (e) {
    json(res, e.status || 500, { error: e.status ? e.message : 'Operasi server gagal. Periksa konfigurasi layanan dan coba lagi.' });
  }
}

module.exports = router;
// Exposed for unit tests only; not part of the HTTP API.
module.exports._test = { encrypt, decrypt, hash, cookie, requirePost, allowedGoogle, quoteSymbol, parseQuote, parseTickers, quoteAllowed };
