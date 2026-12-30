// All dates are handled as Asia/Kolkata wall-clock strings (YYYY-MM-DD).
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n) => String(n).padStart(2, '0');

function build(y, m, d) {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return '';
  return `${y}-${pad(m)}-${pad(d)}`;
}

function toIst(instant) {
  const shifted = new Date(instant.getTime() + 5.5 * 3600 * 1000).toISOString();
  return { date: shifted.slice(0, 10), time: shifted.slice(11, 19) };
}

/** Returns { date, time }; empty strings when the value cannot be read. */
function parseDateTime(value) {
  const none = { date: '', time: '' };
  if (value === null || value === undefined || value === '') return none;
  if (typeof value === 'number') { // Sheets serial number, already in sheet-local time
    const iso = new Date(Math.round((value - 25569) * 86400000)).toISOString();
    return { date: iso.slice(0, 10), time: iso.slice(11, 19) };
  }
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const instant = new Date(text);
    return Number.isNaN(instant.getTime()) ? none : toIst(instant);
  }
  let date = '';
  let rest = '';
  let m;
  if ((m = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(.*)$/))) { date = build(+m[1], +m[2], +m[3]); rest = m[4]; }
  else if ((m = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(.*)$/))) { date = build(+m[3], +m[2], +m[1]); rest = m[4]; } // dd/mm/yyyy
  else if ((m = text.match(/^(\d{1,2})[- ]([A-Za-z]{3,9})[- ,]+(\d{4})(.*)$/))) { date = build(+m[3], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1]); rest = m[4]; }
  return date ? { date, time: parseTime(rest) } : none;
}

function parseTime(value) {
  const m = String(value || '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?/);
  if (!m) return '';
  let hour = +m[1];
  if (m[4]) hour = (hour % 12) + (m[4].toLowerCase() === 'pm' ? 12 : 0);
  return `${pad(hour)}:${m[2]}:${m[3] || '00'}`;
}

const today = () => toIst(new Date()).date;
const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const weekStart = (date) => addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7)); // Monday

module.exports = { parseDateTime, parseTime, today, addDays, weekStart };
