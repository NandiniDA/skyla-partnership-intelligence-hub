// Maps columns by header name (never by position), validates and de-duplicates.
const { parseDateTime, parseTime } = require('./dates');

const key = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

const ENQUIRY_COLUMNS = {
  enquiryId: ['Enquiry ID'],
  receivedDate: ['Received Date', 'Date'],
  receivedTime: ['Received Time', 'Time'],
  name: ['Name', 'Full Name'],
  phone: ['Phone', 'Phone Number', 'Mobile'],
  email: ['Email', 'Email Address'],
  city: ['City / Location', 'City', 'Location'],
  propertyType: ['Property Type'],
  propertySize: ['Property Size'],
  affiliation: ['Property Affiliation', 'Affiliation'],
  message: ['Message'],
  emailSubject: ['Email Subject', 'Subject'],
  messageId: ['Gmail Message ID', 'Message ID'],
  threadId: ['Gmail Thread ID', 'Thread ID'],
  originalBody: ['Original Email Body', 'Email Body'],
};
const LOG_COLUMNS = {
  executedAt: ['Executed At', 'Execution Date and Time', 'Timestamp'],
  runType: ['Run Type'],
  scanned: ['Emails Scanned'],
  added: ['New Records', 'New Records Extracted'],
  duplicates: ['Duplicates Skipped', 'Duplicate Records Skipped'],
  ignored: ['Not Enquiries'],
  failed: ['Failed', 'Failed Records'],
  status: ['Status', 'Sync Status'],
  notes: ['Notes'],
};

function mapColumns(header, spec) {
  const found = (header || []).map(key);
  const columns = {};
  const missing = [];
  for (const [field, names] of Object.entries(spec)) {
    const index = found.findIndex((h) => names.some((n) => key(n) === h));
    if (index >= 0) columns[field] = index;
    else missing.push(names[0]);
  }
  return { columns, missing };
}

const cell = (row, index) => (index === undefined || row[index] === undefined || row[index] === null ? '' : String(row[index]).replace(/^'/, ''));

// Grouping only. Source values are never changed.
const CITY_ALIASES = { hyd: 'hyderabad', hyderbad: 'hyderabad', bangalore: 'bengaluru', vizag: 'visakhapatnam', vizianagaram: 'vizianagaram' };

function groupLabel(value, aliases = {}) {
  let v = String(value).trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.,;:\s]+$/, '');
  if (!v || ['n/a', 'na', '-', 'nil', 'none'].includes(v)) return 'N/A';
  v = aliases[v] || v;
  return v.replace(/(^|[\s(/-])([a-z])/g, (_, p, c) => p + c.toUpperCase());
}

function transformEnquiries(values) {
  const [header, ...rows] = values || [];
  const { columns, missing } = mapColumns(header, ENQUIRY_COLUMNS);
  const required = ['Enquiry ID', 'Received Date', 'Gmail Message ID'].filter((n) => missing.includes(n));
  if (required.length) throw new Error(`Enquiry sheet is missing required column(s): ${required.join(', ')}`);

  const records = [];
  const seen = new Set();
  const quality = { sourceRows: 0, duplicates: 0, undated: 0, missingMessageId: 0, missingColumns: missing };
  rows.forEach((row, i) => {
    if (!row.some((v) => String(v ?? '').trim() !== '')) return;
    quality.sourceRows++;
    const r = {};
    for (const field of Object.keys(ENQUIRY_COLUMNS)) r[field] = cell(row, columns[field]);
    if (r.messageId) {
      if (seen.has(r.messageId)) { quality.duplicates++; return; }
      seen.add(r.messageId);
    } else quality.missingMessageId++;
    const received = parseDateTime(columns.receivedDate === undefined ? '' : row[columns.receivedDate]);
    r.date = received.date;
    r.time = parseTime(r.receivedTime) || received.time;
    if (!r.date) quality.undated++;
    r.key = r.messageId || r.enquiryId || `row-${i + 2}`;
    r.cityGroup = groupLabel(r.city, CITY_ALIASES);
    r.typeGroup = groupLabel(r.propertyType);
    r.sizeGroup = groupLabel(r.propertySize);
    r.affiliationGroup = groupLabel(r.affiliation);
    records.push(r);
  });
  return { records, quality };
}

function transformLogs(values) {
  const [header, ...rows] = values || [];
  const { columns } = mapColumns(header, LOG_COLUMNS);
  return rows.filter((row) => row.some((v) => String(v ?? '') !== '')).map((row) => {
    const at = parseDateTime(row[columns.executedAt]);
    const status = cell(row, columns.status);
    const n = (field) => Number(cell(row, columns[field]).replace(/,/g, '')) || 0;
    const upper = status.toUpperCase();
    const outcome = /ERROR|FAIL/.test(upper) ? 'failed' : /PARTIAL/.test(upper) ? 'partial' : /SUCCESS|COMPLETE/.test(upper) ? 'success' : 'unknown';
    return {
      executedAt: at.date ? `${at.date} ${at.time}` : cell(row, columns.executedAt),
      runType: cell(row, columns.runType), scanned: n('scanned'), added: n('added'),
      duplicates: n('duplicates'), ignored: n('ignored'), failed: n('failed'),
      status, outcome, notes: cell(row, columns.notes),
    };
  }).sort((a, b) => b.executedAt.localeCompare(a.executedAt));
}

module.exports = { transformEnquiries, transformLogs, groupLabel };
