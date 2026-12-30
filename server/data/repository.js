// Data-access layer: picks the source, transforms and caches. Never writes to the source.
const { transformEnquiries, transformLogs } = require('../transform');
const mockSource = require('./mockSource');
const { createSheetsSource } = require('./sheetsSource');

function createRepository(config, source) {
  const active = source || (config.dataSource === 'sheets' ? createSheetsSource(config) : config.dataSource === 'mock' ? mockSource : null);
  if (!active) throw new Error(`Unknown DATA_SOURCE "${config.dataSource}". Use mock or sheets.`);
  let cache = null;
  let pending = null;

  async function reload() {
    const raw = await active.load();
    const { records, quality } = transformEnquiries(raw.enquiries);
    let logs = [];
    let logsError = raw.logsError || null;
    if (raw.logs) {
      try { logs = transformLogs(raw.logs); } catch (error) { logsError = `Sync_Logs could not be read: ${error.message}`; }
    } else if (!logsError && raw.logs === null) logsError = 'Sync_Logs is not available.';
    cache = { records, quality, logs, logsError, fetchedAt: Date.now(), error: null };
    return cache;
  }

  return {
    sourceName: active.name,
    async get({ force = false } = {}) {
      if (!force && cache && Date.now() - cache.fetchedAt < config.cacheTtlMs) return cache;
      if (!pending) pending = reload().finally(() => { pending = null; });
      try {
        return await pending;
      } catch (error) {
        // Keep showing the last good data, clearly marked as stale.
        if (cache) return { ...cache, error: error.message };
        throw error;
      }
    },
  };
}

module.exports = { createRepository };
