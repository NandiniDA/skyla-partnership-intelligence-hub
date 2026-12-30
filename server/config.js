const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

function loadEnvFile() {
  const file = path.join(root, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnvFile();

const num = (value, fallback) => (Number.isFinite(Number(value)) && value !== '' && value !== undefined ? Number(value) : fallback);
const env = process.env;

module.exports = {
  root,
  dataSource: (env.DATA_SOURCE || 'sheets').toLowerCase(),
  port: num(env.PORT, 3000),
  cacheTtlMs: num(env.CACHE_TTL_SECONDS, 60) * 1000,
  autoRefreshSeconds: num(env.AUTO_REFRESH_SECONDS, 300),
  newWindowDays: num(env.NEW_WINDOW_DAYS, 7),
  spreadsheetId: env.SPREADSHEET_ID || '',
  enquiryGid: env.ENQUIRY_GID || '',
  logGid: env.LOG_GID || '',
};
