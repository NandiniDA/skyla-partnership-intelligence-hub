// Connects to the configured source and reconciles counts. Prints no personal data.
const config = require('../server/config');
const { createRepository } = require('../server/data/repository');
const { createSheetsSource } = require('../server/data/sheetsSource');
const mockSource = require('../server/data/mockSource');

const key = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const filled = (row) => row.some((v) => String(v ?? '').trim() !== '');

(async () => {
  const source = config.dataSource === 'mock' ? mockSource : createSheetsSource(config);
  let raw;
  const repo = createRepository(config, { name: source.name, load: async () => (raw = await source.load()) });
  const data = await repo.get();

  // Counted directly from the raw cells, independently of the dashboard code.
  const [header = [], ...rows] = raw.enquiries;
  const idColumn = header.findIndex((h) => key(h) === 'gmailmessageid');
  const used = rows.filter(filled);
  const ids = used.map((r) => String(r[idColumn] ?? '').replace(/^'/, '')).filter(Boolean);
  const unique = new Set(ids).size + (used.length - ids.length);
  const repeated = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  const dates = data.records.map((r) => r.date).filter(Boolean).sort();
  const blank = (f) => data.records.filter((r) => !r[f]).length;

  console.log(`Source:                     ${source.name === 'sheets' ? 'live Google Sheet' : 'SAMPLE DATA (not your Sheet)'}`);
  console.log(`Last row on Enquiry_Data:   ${rows.length + 1} (header is row 1)`);
  console.log(`Non-blank enquiry rows:     ${used.length}`);
  console.log(`Duplicate rows excluded:    ${data.quality.duplicates}`);
  console.log(`Repeated message IDs:       ${repeated.length ? repeated.join(', ') : 'none'}`);
  console.log(`Unique enquiries (cells):   ${unique}`);
  console.log(`Dashboard total:            ${data.records.length}`);
  console.log(`Rows without message ID:    ${data.quality.missingMessageId}`);
  console.log(`Unreadable dates:           ${data.quality.undated}`);
  console.log(`Date range:                 ${dates.length ? `${dates[0]} to ${dates[dates.length - 1]}` : 'none'}`);
  console.log(`Blank name/phone/email:     ${blank('name')} / ${blank('phone')} / ${blank('email')}`);
  console.log(`Missing columns:            ${data.quality.missingColumns.join(', ') || 'none'}`);
  console.log(data.logsError ? `Sync_Logs:                  UNAVAILABLE - ${data.logsError}` : `Sync log runs:              ${data.logs.length}`);
  if (data.logsError && source.discoverTabs) {
    const tabs = await source.discoverTabs();
    console.log(tabs.length ? `Tabs Google reports (name = gid): ${tabs.map((t) => `${t.name} = ${t.gid}`).join(', ')}` : 'Could not list the tabs automatically. Open the Sync_Logs tab and copy the number after gid= from the address bar.');
  }
  const ok = unique === data.records.length;
  console.log(ok ? 'RESULT: counts reconcile' : 'RESULT: MISMATCH, do not rely on the dashboard totals');
  process.exitCode = ok ? 0 : 1;
})().catch((error) => {
  console.error(`CONNECTION FAILED: ${error.message}`);
  process.exitCode = 1;
});
