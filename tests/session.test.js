const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.TOKEN_ENCRYPTION_KEY = '01'.repeat(32);
process.env.APP_ORIGIN = 'https://ruang-keuangan-nu.vercel.app';
const router = require('../api/[...route].js');
const { encrypt, decrypt, hash, cookie, requirePost, allowedGoogle, quoteSymbol, parseQuote, parseTickers, quoteAllowed } = router._test;

test('encryption roundtrip and tamper rejection', () => {
  const cipher = encrypt('private-refresh-token');
  assert.equal(decrypt(cipher), 'private-refresh-token');
  const parts = cipher.split('.');
  parts[1] = Buffer.from('tampered').toString('base64url');
  assert.throws(() => decrypt(parts.join('.')));
});

test('sessions use secure host-only cookies', () => {
  const value = cookie('__Host-ruang', 'test', 30);
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) assert.ok(value.includes(flag));
  assert.ok(!value.includes('Domain='));
  assert.equal(hash('token').length, 64);
});

test('mutations require exact app origin', () => {
  assert.doesNotThrow(() => requirePost({ method: 'POST', headers: { origin: process.env.APP_ORIGIN } }));
  assert.throws(() => requirePost({ method: 'POST', headers: { origin: 'https://other.example' } }));
  assert.throws(() => requirePost({ method: 'GET', headers: { origin: process.env.APP_ORIGIN } }));
});

test('Google adapter only accepts expected APIs', () => {
  assert.equal(allowedGoogle(new URL('https://sheets.googleapis.com/v4/spreadsheets/id/values/RuangData!A2'), 'GET'), true);
  assert.equal(allowedGoogle(new URL('https://example.com/v4/spreadsheets'), 'POST'), false);
  assert.equal(allowedGoogle(new URL('https://www.googleapis.com/drive/v3/files/id'), 'DELETE'), false);
  assert.equal(allowedGoogle(new URL('https://sheets.googleapis.com/v4/spreadsheets/id'), 'DELETE'), false);
});

test('quote symbols use the Jakarta suffix and indices stay raw', () => {
  assert.equal(quoteSymbol('BBCA'), 'BBCA.JK');
  assert.equal(quoteSymbol('^JKSE'), '^JKSE');
});

test('quote parsing reads Yahoo chart metadata', () => {
  const quote = parseQuote('BBCA', { chart: { result: [{ meta: { regularMarketPrice: 6100, chartPreviousClose: 5950, currency: 'IDR', exchangeName: 'JKT' } }] } });
  assert.equal(quote.price, 6100);
  assert.equal(quote.previousClose, 5950);
  assert.equal(quote.change, 150);
  assert.ok(Math.abs(quote.changePercent - 2.5210084) < 0.01);
  assert.throws(() => parseQuote('ZZZZ', { chart: { result: [] } }));
});

test('ticker list is normalized, deduplicated, and capped', () => {
  assert.deepEqual(parseTickers(' bbca, tlkm,BBCA,^jkse,bad!,ABCDE'), ['BBCA', 'TLKM', '^JKSE']);
  const many = Array.from({ length: 30 }, (_, i) => String.fromCharCode(65, 65 + Math.floor(i / 26), 65 + (i % 26), 65)).join(',');
  assert.equal(parseTickers(many).length, 20);
  assert.deepEqual(parseTickers(''), []);
  assert.deepEqual(parseTickers(null), []);
});

test('quotes without a session cookie are rejected', async () => {
  let status = 0, body = null;
  const res = {
    setHeader() {},
    status(code) { status = code; return this; },
    json(data) { body = data; return this; },
  };
  await router({ method: 'GET', url: '/api/quotes?tickers=BBCA', headers: {} }, res);
  assert.equal(status, 401);
  assert.match(body.error, /login/i);
});

test('quote rate limit allows 120 requests per user per hour', () => {
  for (let i = 0; i < 120; i++) assert.equal(quoteAllowed('rate-test-user'), true);
  assert.equal(quoteAllowed('rate-test-user'), false);
  assert.equal(quoteAllowed('other-user'), true);
});
