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
function json(res, status, data) {
  res.setHeader('Cache-Control', 'no-store');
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

const routes = {
  'auth/login': login,
  'auth/callback': callback,
  'auth/session': sessionRoute,
  'auth/logout': logout,
  'google': googleRoute,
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
module.exports._test = { encrypt, decrypt, hash, cookie, requirePost, allowedGoogle };
