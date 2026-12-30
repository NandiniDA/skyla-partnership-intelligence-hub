const test = require('node:test');
const assert = require('node:assert');
const { transformEnquiries, transformLogs } = require('../server/transform');
const { parseDateTime, weekStart } = require('../server/dates');
const { analytics, filterRecords, syncSummary } = require('../server/analytics');
const { createRepository } = require('../server/data/repository');
const { createSheetsSource } = require('../server/data/sheetsSource');
const { toCsv } = require('../server/export');
const { createServer } = require('../server/index');
const mock = require('../server/data/mockSource');

const HEAD = ['Name', 'Gmail Message ID', 'Phone', 'Received Date', 'Enquiry ID', 'City / Location', 'Message'];
const opts = { today: '2026-12-30', newWindowDays: 7 };

test('maps by header name, keeps leading zeros, skips duplicate message IDs', () => {
  const { records, quality } = transformEnquiries([HEAD,
    ['A', 'm1', '0991', '2026-12-30', 'E1', ' hyderabad ', ''],
    ['A', 'm1', '0991', '2026-12-30', 'E1', 'Hyderabad', ''],
    ['B', 'm2', '', '29/12/2026', 'E2', 'Bangalore'],
    ['', '', '', '', '', '', ''],
    ['C', 'm3', '1', 'not a date', 'E3', '']]);
  assert.strictEqual(records.length, 3);
  assert.deepStrictEqual([quality.sourceRows, quality.duplicates, quality.undated], [4, 1, 1]);
  assert.strictEqual(records[0].phone, '0991');
  assert.deepStrictEqual(records.map((r) => r.cityGroup), ['Hyderabad', 'Bengaluru', 'N/A']);
  assert.strictEqual(records[0].city, ' hyderabad ');
});

test('fails loudly when a required column is missing', () => {
  assert.throws(() => transformEnquiries([['Name'], ['A']]), /missing required column/);
});

test('date formats and Asia/Kolkata', () => {
  assert.strictEqual(parseDateTime('2026-12-29T20:00:00Z').date, '2026-12-30');
  assert.strictEqual(parseDateTime(46386).date, '2026-12-30');
  assert.strictEqual(parseDateTime('30-Dec-2026').date, '2026-12-30');
  assert.strictEqual(parseDateTime('31/02/2026').date, '');
  assert.strictEqual(weekStart('2026-12-30'), '2026-12-28');
});

test('metrics reconcile with records', async () => {
  const data = await createRepository({ dataSource: 'mock', cacheTtlMs: 0 }, mock).get();
  const a = analytics(data.records, {}, opts);
  assert.strictEqual(data.quality.sourceRows - data.quality.duplicates, a.kpis.total);
  const sum = (list) => list.reduce((s, x) => s + x.count, 0);
  for (const list of [a.city, a.type, a.size, a.affiliation, ...Object.values(a.trends)]) assert.strictEqual(sum(list), a.kpis.total);
  for (const t of [a.typeByCity, a.sizeByCity, a.typeByAffiliation]) assert.strictEqual(t.cells.flat().reduce((s, n) => s + n, 0), a.kpis.total);
  const city = a.city[0];
  assert.strictEqual(filterRecords(data.records, { city: city.label }).length, city.count);
});

test('sync summary separates scanned from extracted', () => {
  const s = syncSummary(transformLogs([['Executed At', 'Emails Scanned', 'New Records', 'Status'],
    ['2026-12-30 10:00:00', '50', '2', 'SUCCESS'], ['2026-12-30 11:00:00', '5', '0', 'ERROR']]));
  assert.deepStrictEqual([s.totals.scanned, s.totals.added], [55, 2]);
  assert.strictEqual(s.latest.outcome, 'failed');
  assert.strictEqual(s.lastSuccess.executedAt, '2026-12-30 10:00:00');
});

test('keeps the last good data when a refresh fails', async () => {
  let fail = false;
  const source = { name: 'x', load: async () => { if (fail) throw new Error('offline'); return mock.load(); } };
  const repo = createRepository({ cacheTtlMs: 0 }, source);
  await repo.get();
  fail = true;
  const stale = await repo.get({ force: true });
  assert.strictEqual(stale.error, 'offline');
  assert.ok(stale.records.length > 0);
});

const reply = (body, extra = {}) => ({ ok: true, status: 200, url: 'https://doc.googleusercontent.com/x',
  headers: { get: () => 'text/csv' }, text: async () => body, ...extra });
const sheetConfig = { spreadsheetId: 'abc', enquiryGid: '11', logGid: '22' };

test('public CSV export: multiline cells, quotes and leading zeros survive (stubbed, no network)', async () => {
  const urls = [];
  const source = createSheetsSource(sheetConfig, async (url) => {
    urls.push(url);
    return reply(url.endsWith('gid=11')
      ? '\ufeffGmail Message ID,Phone,Message\r\nm1,0991,"line 1\nline ""2"", end"\r\nm2,,'
      : 'Executed At,Status\n2026-12-30 10:00:00,SUCCESS\n');
  });
  const data = await source.load();
  assert.deepStrictEqual(data.enquiries[1], ['m1', '0991', 'line 1\nline "2", end']);
  assert.deepStrictEqual(data.enquiries[2], ['m2', '', '']);
  assert.strictEqual(data.logs.length, 2);
  assert.ok(urls.every((u) => u.startsWith('https://docs.google.com/spreadsheets/d/abc/export?format=csv&gid=')));
});

test('clear errors: not public, wrong tab, missing settings', async () => {
  const signIn = createSheetsSource(sheetConfig, async () => reply('<html>', { url: 'https://accounts.google.com/signin' }));
  await assert.rejects(signIn.load(), /Public access/);
  const wrongTab = createSheetsSource(sheetConfig, async () => reply('a,b'));
  await assert.rejects(wrongTab.load(), /ENQUIRY_GID/);
  await assert.rejects(createSheetsSource({ spreadsheetId: 'abc', enquiryGid: '', logGid: '' }).load(), /ENQUIRY_GID/);
});

test('CSV neutralises formulas from form input', () => {
  assert.ok(toCsv([{ name: '=HYPERLINK("x")' }]).includes(`"'=HYPERLINK(""x"")"`));
});

test('API end to end', async (t) => {
  const server = createServer(createRepository({ cacheTtlMs: 60000 }, mock));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const list = await (await fetch(`${base}/api/enquiries?pageSize=10&page=2`)).json();
  assert.strictEqual(list.items.length, 10);
  assert.strictEqual(list.total, 160);
  const one = await (await fetch(`${base}/api/enquiries/${list.items[0].key}`)).json();
  assert.ok(one.originalBody.includes('Partnerships Form'));
  const xlsx = Buffer.from(await (await fetch(`${base}/api/export?format=xlsx`)).arrayBuffer());
  assert.strictEqual(xlsx.subarray(0, 2).toString(), 'PK');
  assert.strictEqual((await fetch(`${base}/api/enquiries`, { method: 'DELETE' })).status, 405);
  assert.strictEqual((await fetch(`${base}/..%2fpackage.json`)).status, 404);
  assert.strictEqual((await fetch(`${base}/api/sync`)).status, 200);
});

test('Sync_Logs problems never block the enquiry data', async () => {
  const enquiryCsv = 'Enquiry ID,Received Date,Gmail Message ID,Name\nE1,2026-12-30,m1,A\nE2,2026-12-29,m2,B';
  const make = (logBody, cfg = sheetConfig) => createSheetsSource(cfg, async (url) => reply(url.endsWith('gid=11') ? enquiryCsv : logBody));
  // LOG_GID pointing at a tab with the wrong headers
  let raw = await make(enquiryCsv).load();
  assert.strictEqual(raw.enquiries.length, 3);
  assert.match(raw.logsError, /Executed At.*Enquiry ID/);
  const repo = createRepository({ cacheTtlMs: 0 }, { name: 'x', load: async () => raw });
  const data = await repo.get();
  assert.strictEqual(data.records.length, 2);
  assert.deepStrictEqual(data.logs, []);
  // LOG_GID equal to ENQUIRY_GID, and LOG_GID missing
  assert.match((await make(enquiryCsv, { ...sheetConfig, logGid: '11' }).load()).logsError, /same as ENQUIRY_GID/);
  assert.match((await make('', { ...sheetConfig, logGid: '' }).load()).logsError, /LOG_GID is not set/);
  // header match ignores case
  raw = await make('executed at,Status\n2026-12-30 10:00:00,SUCCESS').load();
  assert.strictEqual(raw.logsError, null);
  // a wrong ENQUIRY_GID is still a hard error
  await assert.rejects(createSheetsSource(sheetConfig, async () => reply('Executed At,Status')).load(), /ENQUIRY_GID/);
});

test('password gate: open locally, locked without a password on Vercel, cookie login when set', async (t) => {
  const server = createServer(createRepository({ cacheTtlMs: 60000 }, mock));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); delete process.env.DASHBOARD_PASSWORD; delete process.env.VERCEL; });
  const base = `http://127.0.0.1:${server.address().port}`;
  delete process.env.DASHBOARD_PASSWORD;
  assert.strictEqual((await fetch(`${base}/api/meta`)).status, 200); // local default: no gate

  process.env.VERCEL = '1'; // deployed without a password: fail closed
  assert.strictEqual((await fetch(`${base}/api/meta`)).status, 503);
  assert.strictEqual((await fetch(`${base}/api/enquiries`)).status, 503);
  delete process.env.VERCEL;

  process.env.DASHBOARD_PASSWORD = 'correct horse';
  const locked = await fetch(`${base}/api/enquiries`);
  assert.strictEqual(locked.status, 401);
  assert.strictEqual((await locked.json()).login, true);
  const post = (body) => fetch(`${base}/api/login`, { method: 'POST', body: JSON.stringify(body) });
  assert.strictEqual((await post({ password: 'wrong' })).status, 401);
  const ok = await post({ password: 'correct horse' });
  assert.strictEqual(ok.status, 200);
  const set = ok.headers.get('set-cookie');
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Strict/);
  const session = set.split(';')[0];
  assert.strictEqual((await fetch(`${base}/api/meta`, { headers: { cookie: session } })).status, 200);
  assert.strictEqual((await fetch(`${base}/api/meta`, { headers: { cookie: 'skyla_session=forged' } })).status, 401);
  assert.strictEqual((await fetch(`${base}/api/login`)).status, 405);
});
