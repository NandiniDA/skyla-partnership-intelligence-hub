// Lists tab names and gids of the configured Sheet (best effort). Prints no enquiry data.
const config = require('../server/config');
const { createSheetsSource } = require('../server/data/sheetsSource');
createSheetsSource(config).discoverTabs().then((tabs) => {
  if (!tabs.length) return console.log('Could not list the tabs. Open each tab in Google Sheets and copy the number after gid= from the address bar.');
  for (const t of tabs) console.log(`${t.name} = ${t.gid}${String(t.gid) === String(config.enquiryGid) ? '   <- ENQUIRY_GID' : ''}${String(t.gid) === String(config.logGid) ? '   <- LOG_GID' : ''}`);
});
