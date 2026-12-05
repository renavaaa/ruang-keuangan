// Safe diagnostics: reports presence/validity of configuration, never secret values.
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const required = ['APP_ORIGIN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI', 'SUPABASE_URL', 'SUPABASE_SERVER_KEY', 'TOKEN_ENCRYPTION_KEY'];
  const env = {};
  for (const key of required) env[key] = Boolean(process.env[key]);

  const out = {
    env,
    appOrigin: process.env.APP_ORIGIN || null,
    redirect: process.env.GOOGLE_REDIRECT_URI || null,
    keyValid: false,
    db: null,
    google: null,
  };

  const rawKey = process.env.TOKEN_ENCRYPTION_KEY || '';
  out.keyValid = /^[0-9a-fA-F]{64}$/.test(rawKey);

  try {
    const base = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
    const r = await fetch(base + '/rest/v1/app_sessions?select=token_hash&limit=1', {
      headers: {
        apikey: process.env.SUPABASE_SERVER_KEY || '',
        Authorization: 'Bearer ' + (process.env.SUPABASE_SERVER_KEY || ''),
      },
    });
    out.db = { status: r.status, ok: r.ok };
    if (!r.ok) out.db.sample = (await r.text()).slice(0, 180);
  } catch (e) {
    out.db = { ok: false, error: String(e.message).slice(0, 180) };
  }

  // A fake code distinguishes bad client credentials (invalid_client)
  // from good credentials (invalid_grant for a fake code).
  try {
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({
        code: 'diagnostic-invalid-code',
        client_id: process.env.GOOGLE_CLIENT_ID || '',
        client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
        redirect_uri: process.env.GOOGLE_REDIRECT_URI || '',
        grant_type: 'authorization_code',
      }),
    });
    const d = await r.json();
    out.google = { status: r.status, error: d.error || null, detail: (d.error_description || '').slice(0, 140) };
  } catch (e) {
    out.google = { ok: false, error: String(e.message).slice(0, 140) };
  }

  res.status(200).json(out);
};
