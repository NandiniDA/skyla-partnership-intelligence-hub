// Optional shared-password gate. Local use needs none; a public deployment must set DASHBOARD_PASSWORD.
const crypto = require('crypto');

const COOKIE = 'skyla_session';
const MAX_AGE = 8 * 60 * 60;
const onVercel = () => Boolean(process.env.VERCEL);
const password = () => process.env.DASHBOARD_PASSWORD || '';
const token = () => crypto.createHmac('sha256', password()).update('skyla-hub-session-v1').digest('hex');

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function cookieOf(req) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === COOKIE) return rest.join('=');
  }
  return '';
}

const authenticated = (req) => password() !== '' && safeEqual(cookieOf(req), token());
const secure = (req) => onVercel() || req.headers['x-forwarded-proto'] === 'https';
const cookie = (req, value, age) => `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${secure(req) ? '; Secure' : ''}`;

async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === 'string' ? req.body : Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body);
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 4096) break;
  }
  return data;
}

/** Returns null when the request may continue, or { status, body } when it must be refused. */
function check(req) {
  if (password() === '') {
    // Fail closed: a deployed copy without a password would publish enquirer details to anyone.
    return onVercel() ? { status: 503, body: { error: 'DASHBOARD_PASSWORD is not set in the Vercel environment variables, so the data is locked.' } } : null;
  }
  return authenticated(req) ? null : { status: 401, body: { error: 'Sign in to view the dashboard.', login: true } };
}

async function login(req) {
  if (password() === '') return { status: onVercel() ? 503 : 200, body: onVercel() ? { error: 'DASHBOARD_PASSWORD is not set in the Vercel environment variables.' } : { ok: true }, headers: {} };
  let given = '';
  try { given = String(JSON.parse(await readBody(req)).password ?? ''); } catch { /* treated as a wrong password */ }
  if (!safeEqual(crypto.createHash('sha256').update(given).digest('hex'), crypto.createHash('sha256').update(password()).digest('hex'))) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return { status: 401, body: { error: 'Incorrect password.' }, headers: {} };
  }
  return { status: 200, body: { ok: true }, headers: { 'Set-Cookie': cookie(req, token(), MAX_AGE) } };
}

const logout = (req) => ({ status: 200, body: { ok: true }, headers: { 'Set-Cookie': cookie(req, '', 0) } });

module.exports = { check, login, logout };
