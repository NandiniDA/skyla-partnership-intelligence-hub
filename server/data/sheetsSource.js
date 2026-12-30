// Read-only access to a link-shared Google Sheet through its CSV export. No credentials.
const PUBLIC_HINT = 'Set the Sheet to General access: "Anyone with the link" = Viewer. Your Google Workspace may block this.';

/** RFC 4180 CSV: quoted fields may contain commas, quotes and line breaks. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const s = text.replace(/^\ufeff/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (s[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (quoted) throw new Error('The CSV download was incomplete.');
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function createSheetsSource(config, fetchImpl = fetch) {
  async function readTab(tab, gid) {
    const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(config.spreadsheetId)}/export?format=csv&gid=${encodeURIComponent(gid)}`;
    let res;
    try {
      res = await fetchImpl(url, { signal: AbortSignal.timeout(30000) });
    } catch (error) {
      throw new Error(`Could not reach Google (${error.cause?.code || error.message}). Check the internet connection or proxy.`);
    }
    const signIn = /^https:\/\/accounts\.google\.com/.test(res.url || '');
    const html = /text\/html/i.test(res.headers.get('content-type') || '');
    if (signIn || res.status === 401 || res.status === 403) throw new Error(`Public access to the Sheet is not available (HTTP ${res.status}). ${PUBLIC_HINT}`);
    if (res.status === 404) throw new Error('Spreadsheet not found (HTTP 404). Check SPREADSHEET_ID.');
    if (!res.ok) throw new Error(`Google could not export ${tab} (HTTP ${res.status}). Check its gid in .env.`);
    if (html) throw new Error(`Google returned a web page instead of ${tab} data. ${PUBLIC_HINT}`);
    return parseCsv(await res.text());
  }

  const norm = (h) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const headerOf = (rows) => (rows[0] || []).map((h) => String(h ?? '').trim()).filter(Boolean);
  const hasHeader = (rows, name) => (rows[0] || []).some((h) => norm(h) === norm(name));
  const shown = (rows) => { const h = headerOf(rows); return h.length ? h.slice(0, 15).join(' | ') : '(first row is empty)'; };

  /** Best effort: asks Google for the tab names and gids of the shared Sheet. Never used silently. */
  async function discoverTabs() {
    try {
      const res = await fetchImpl(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(config.spreadsheetId)}/htmlview`, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) return [];
      const html = await res.text();
      const tabs = [];
      for (const m of html.matchAll(/name:\s*"((?:[^"\\]|\\.)*)"[^}]*?gid:\s*"(\d+)"/g)) tabs.push({ name: m[1], gid: m[2] });
      return tabs;
    } catch { return []; }
  }

  async function loadLogs() {
    if (config.logGid === '' || config.logGid === undefined) throw new Error('LOG_GID is not set in .env.');
    if (String(config.logGid) === String(config.enquiryGid)) throw new Error('LOG_GID is the same as ENQUIRY_GID, so it points at the Enquiry_Data tab. Set LOG_GID to the gid of the Sync_Logs tab.');
    const logs = await readTab('Sync_Logs', config.logGid);
    if (!hasHeader(logs, 'Executed At')) {
      throw new Error(`LOG_GID does not point to the Sync_Logs tab. Expected an "Executed At" header; the tab it points to has: ${shown(logs)}`);
    }
    return logs;
  }

  return {
    name: 'sheets',
    discoverTabs,
    async load() {
      const missing = [['SPREADSHEET_ID', config.spreadsheetId], ['ENQUIRY_GID', config.enquiryGid]]
        .filter(([, value]) => value === '' || value === undefined).map(([name]) => name);
      if (missing.length) throw new Error(`Set ${missing.join(', ')} in the .env file, then restart.`);
      const enquiries = await readTab('Enquiry_Data', config.enquiryGid);
      if (!hasHeader(enquiries, 'Gmail Message ID')) {
        throw new Error(`ENQUIRY_GID does not point to the Enquiry_Data tab (no "Gmail Message ID" header). Headers found: ${shown(enquiries)}`);
      }
      // Sync_Logs is optional: a problem here must never block the enquiry pages.
      let logs = null;
      let logsError = null;
      try {
        logs = await loadLogs();
      } catch (error) {
        logsError = error.message;
      }
      return { enquiries, logs, logsError };
    },
  };
}

module.exports = { createSheetsSource, parseCsv };
