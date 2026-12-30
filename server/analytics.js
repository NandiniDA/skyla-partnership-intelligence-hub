const { addDays, weekStart } = require('./dates');

const DIMENSIONS = { city: 'cityGroup', type: 'typeGroup', size: 'sizeGroup', affiliation: 'affiliationGroup' };
const SEARCH_FIELDS = ['enquiryId', 'date', 'name', 'phone', 'email', 'city', 'propertyType', 'propertySize', 'affiliation', 'message'];

function filterRecords(records, q, { ignoreDates = false } = {}) {
  const term = (q.q || '').trim().toLowerCase();
  return records.filter((r) => {
    if (!ignoreDates) {
      if ((q.from || q.to) && !r.date) return false;
      if (q.from && r.date < q.from) return false;
      if (q.to && r.date > q.to) return false;
    }
    for (const [param, field] of Object.entries(DIMENSIONS)) if (q[param] && r[field] !== q[param]) return false;
    return !term || SEARCH_FIELDS.some((f) => r[f].toLowerCase().includes(term));
  });
}

function sortRecords(records, sort = 'date', dir = 'desc') {
  const allowed = [...SEARCH_FIELDS];
  const field = allowed.includes(sort) ? sort : 'date';
  const sign = dir === 'asc' ? 1 : -1;
  const value = (r) => (field === 'date' ? (r.date ? `${r.date} ${r.time}` : '') : r[field]);
  return [...records].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (!x || !y) return x ? -1 : y ? 1 : 0; // blanks last in both directions
    return sign * x.localeCompare(y, 'en', { numeric: true, sensitivity: 'base' });
  });
}

function countBy(records, field) {
  const map = new Map();
  for (const r of records) map.set(r[field], (map.get(r[field]) || 0) + 1);
  return [...map].map(([label, count]) => ({ label, count }))
    .sort((a, b) => (a.label === 'N/A') - (b.label === 'N/A') || b.count - a.count || a.label.localeCompare(b.label));
}

// Rows and columns each sum exactly to the filtered total: the tail is grouped as "Other".
function crossTab(records, rowField, colField, maxRows = 10, maxCols = 8) {
  const top = (field, max) => {
    const all = countBy(records, field).map((c) => c.label);
    return all.length > max ? [...all.slice(0, max - 1), 'Other'] : all;
  };
  const rows = top(rowField, maxRows);
  const cols = top(colField, maxCols);
  const cells = rows.map(() => cols.map(() => 0));
  for (const r of records) {
    let i = rows.indexOf(r[rowField]);
    let j = cols.indexOf(r[colField]);
    if (i < 0) i = rows.indexOf('Other');
    if (j < 0) j = cols.indexOf('Other');
    cells[i][j]++;
  }
  return { rows, cols, cells };
}

const nextMonth = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
};
const PERIODS = {
  daily: { of: (d) => d, next: (d) => addDays(d, 1) },
  weekly: { of: weekStart, next: (d) => addDays(d, 7) },
  monthly: { of: (d) => d.slice(0, 7), next: nextMonth },
  yearly: { of: (d) => d.slice(0, 4), next: (y) => String(Number(y) + 1) },
};

// Continuous series: periods with no enquiries appear as zero.
function series(records, period, from, to) {
  const { of, next } = PERIODS[period];
  const counts = new Map();
  for (const r of records) if (r.date) counts.set(of(r.date), (counts.get(of(r.date)) || 0) + 1);
  const keys = [...counts.keys()].sort();
  const start = from ? of(from) : keys[0];
  const end = to ? of(to) : keys[keys.length - 1];
  const out = [];
  for (let k = start; k && end && k <= end && out.length < 5000; k = next(k)) out.push({ label: k, count: counts.get(k) || 0 });
  return out;
}

function monthOverMonth(monthly, todayDate) {
  return monthly.map((m, i) => {
    const previous = i ? monthly[i - 1].count : null;
    return {
      month: m.label, count: m.count, previous,
      change: previous === null ? null : m.count - previous,
      percent: previous ? Math.round(((m.count - previous) / previous) * 1000) / 10 : null,
      inProgress: m.label === todayDate.slice(0, 7),
    };
  });
}

function analytics(records, query, { today, newWindowDays }) {
  const filtered = filterRecords(records, query);
  const current = filterRecords(records, query, { ignoreDates: true });
  const since = (start) => current.filter((r) => r.date >= start && r.date <= today).length;
  const monthly = series(filtered, 'monthly', query.from, query.to);
  return {
    today,
    kpis: {
      total: filtered.length,
      new: since(addDays(today, -(newWindowDays - 1))),
      today: since(today),
      week: since(weekStart(today)),
      month: since(`${today.slice(0, 7)}-01`),
      undated: filtered.filter((r) => !r.date).length,
      newWindowDays,
    },
    city: countBy(filtered, 'cityGroup'),
    type: countBy(filtered, 'typeGroup'),
    size: countBy(filtered, 'sizeGroup'),
    affiliation: countBy(filtered, 'affiliationGroup'),
    typeByCity: crossTab(filtered, 'cityGroup', 'typeGroup'),
    sizeByCity: crossTab(filtered, 'cityGroup', 'sizeGroup'),
    typeByAffiliation: crossTab(filtered, 'typeGroup', 'affiliationGroup'),
    trends: {
      daily: series(filtered, 'daily', query.from, query.to),
      weekly: series(filtered, 'weekly', query.from, query.to),
      monthly,
      yearly: series(filtered, 'yearly', query.from, query.to),
    },
    monthOverMonth: monthOverMonth(monthly, today),
  };
}

function syncSummary(logs) {
  const sum = (f) => logs.reduce((total, l) => total + l[f], 0);
  return {
    lastSuccess: logs.find((l) => l.outcome === 'success') || null,
    latest: logs[0] || null,
    totals: { runs: logs.length, scanned: sum('scanned'), added: sum('added'), duplicates: sum('duplicates'), failed: sum('failed') },
    history: logs.slice(0, 500),
  };
}

module.exports = { filterRecords, sortRecords, analytics, syncSummary, countBy, series };
