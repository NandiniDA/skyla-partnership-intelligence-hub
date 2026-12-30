const http = require('http');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { createRepository } = require('./data/repository');
const { filterRecords, sortRecords, analytics, syncSummary, countBy } = require('./analytics');
const { toCsv, toXlsx } = require('./export');
const { today } = require('./dates');
const auth = require('./auth');

const PUBLIC = path.join(config.root, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };
const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  'Cache-Control': 'no-store',
};

function createServer(repo = createRepository(config)) {
  const send = (res, status, type, body, extra = {}) => {
    res.writeHead(status, { ...SECURITY, 'Content-Type': type, ...extra });
    res.end(body);
  };
  const json = (res, status, value) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(value));

  function meta(data) {
    const options = (field) => countBy(data.records, field).map((c) => c.label);
    return {
      source: repo.sourceName, fetchedAt: data.fetchedAt, error: data.error, quality: data.quality,
      total: data.records.length, autoRefreshSeconds: config.autoRefreshSeconds,
      options: { city: options('cityGroup'), type: options('typeGroup'), size: options('sizeGroup'), affiliation: options('affiliationGroup') },
    };
  }

  async function api(req, res, url) {
    const q = Object.fromEntries(url.searchParams);
    if (url.pathname === '/api/login' || url.pathname === '/api/logout') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Use POST' });
      const r = url.pathname === '/api/login' ? await auth.login(req) : auth.logout(req);
      return send(res, r.status, 'application/json; charset=utf-8', JSON.stringify(r.body), r.headers);
    }
    const blocked = auth.check(req);
    if (blocked) return json(res, blocked.status, blocked.body);
    if (url.pathname === '/api/refresh') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Use POST' });
      return json(res, 200, meta(await repo.get({ force: true })));
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'This dashboard is read-only' });
    const data = await repo.get();

    if (url.pathname === '/api/meta') return json(res, 200, meta(data));
    if (url.pathname === '/api/analytics') return json(res, 200, analytics(data.records, q, { today: today(), newWindowDays: config.newWindowDays }));
    if (url.pathname === '/api/sync') return json(res, 200, data.logsError ? { unavailable: true, message: data.logsError } : syncSummary(data.logs));
    if (url.pathname === '/api/enquiries') {
      const rows = sortRecords(filterRecords(data.records, q), q.sort, q.dir);
      const pageSize = Math.min(Math.max(parseInt(q.pageSize, 10) || 25, 1), 100);
      const pages = Math.max(Math.ceil(rows.length / pageSize), 1);
      const page = Math.min(Math.max(parseInt(q.page, 10) || 1, 1), pages);
      const items = rows.slice((page - 1) * pageSize, page * pageSize)
        .map(({ originalBody, ...rest }) => rest);
      return json(res, 200, { total: rows.length, page, pages, pageSize, items });
    }
    if (url.pathname.startsWith('/api/enquiries/')) {
      const id = decodeURIComponent(url.pathname.slice('/api/enquiries/'.length));
      const record = data.records.find((r) => r.key === id);
      return record ? json(res, 200, record) : json(res, 404, { error: 'Enquiry not found' });
    }
    if (url.pathname === '/api/export') {
      const rows = sortRecords(filterRecords(data.records, q), q.sort, q.dir);
      const xlsx = q.format === 'xlsx';
      return send(res, 200, xlsx ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv; charset=utf-8',
        xlsx ? toXlsx(rows) : toCsv(rows),
        { 'Content-Disposition': `attachment; filename="skyla-enquiries-${today()}.${xlsx ? 'xlsx' : 'csv'}"` });
    }
    return json(res, 404, { error: 'Unknown endpoint' });
  }

  return http.createServer(async (req, res) => {
    try {
      // Local use only: reject other host names (blocks DNS rebinding).
      // On Vercel the host is the deployment domain and access is controlled by the password gate instead.
      if (!process.env.VERCEL && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return json(res, 403, { error: 'Local access only' });
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = path.join(PUBLIC, path.basename(name));
      if (name !== path.basename(name) || !TYPES[path.extname(file)] || !fs.existsSync(file)) return send(res, 404, 'text/plain', 'Not found');
      return send(res, 200, TYPES[path.extname(file)], fs.readFileSync(file));
    } catch (error) {
      console.error(`Request failed: ${error.message}`);
      return json(res, 502, { error: error.message });
    }
  });
}

if (require.main === module) {
  const server = createServer();
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${config.port} is in use. Set PORT in .env.` : e.message);
    process.exit(1);
  });
  server.listen(config.port, '127.0.0.1', () => {
    console.log(`Skyla Partnership Intelligence Hub: http://localhost:${config.port}  (data source: ${config.dataSource})`);
  });
}

module.exports = { createServer };
