// Writes fictional sample data in the same shape the Sheets API returns.
const fs = require('fs');
const path = require('path');

const HEADERS = ['Enquiry ID', 'Received Date', 'Received Time', 'Name', 'Phone', 'Email',
  'City / Location', 'Property Type', 'Property Size', 'Property Affiliation', 'Message',
  'Email Subject', 'Gmail Message ID', 'Gmail Thread ID', 'Original Email Body'];
const SUBJECT = 'New form submission on Webflow for Skyla Collective Group Website';

let seed = 42;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = (list) => list[Math.floor(rand() * list.length)];
const pad = (n) => String(n).padStart(2, '0');

const cities = ['Hyderabad', 'Hyderabad', 'Hyderabad', 'hyderabad ', 'Khammam', 'Warangal',
  'Vijayawada', 'Visakhapatnam', 'Bangalore', 'Bengaluru', 'Karimnagar', 'Nizamabad', ''];
const types = ['Building', 'Building', 'Land', 'Apartment', 'Villa', 'Hotel', ''];
const sizes = ['Below 1000 sq. yds.', '1000-5000 sq. yds.', '1000-5000 sq. yds.', '5000-10000 sq. yds.', 'Above 10000 sq. yds.', ''];
const affiliations = ['Owner', 'Owner', 'An Agent', 'Developer', ''];
const messages = ['', '', 'Interested in a revenue share model.', 'Please call after 6 PM.',
  'New building, ready in March.\nNear the metro station.', 'Looking for a long-term lease partner.'];

const rows = [];
for (let i = 1; i <= 160; i++) {
  const day = new Date(Date.UTC(2025, 0, 6) + Math.floor(Math.pow(rand(), 0.7) * 723) * 86400000);
  if (i > 152) day.setTime(Date.UTC(2026, 11, 30) - (160 - i) * 86400000); // recent records
  const date = day.toISOString().slice(0, 10);
  const time = `${pad(8 + Math.floor(rand() * 14))}:${pad(Math.floor(rand() * 60))}:${pad(Math.floor(rand() * 60))}`;
  const v = {
    name: `Sample Person ${pad(i)}`,
    phone: i % 11 === 0 ? '' : `0${String(9000000000 + i)}`,
    email: i % 13 === 0 ? '' : `sample${i}@example.com`,
    city: pick(cities), type: pick(types), size: pick(sizes), aff: pick(affiliations), msg: pick(messages),
  };
  const id = `mock${String(i).padStart(12, '0')}`;
  const body = `Form: Partnerships Form\n\nSite: Skyla Collective Group Website\n\nSubmitted content:\nname: ${v.name}\nPhone: ${v.phone}\nemail: ${v.email}\ncity-location: ${v.city}\nproperty-type: ${v.type}\nProperty Size: ${v.size}\nProperty Affiliation: ${v.aff}\nmessage: ${v.msg}`;
  rows.push([`SKY-PE-${id}`, date, time, v.name, v.phone, v.email, v.city, v.type, v.size, v.aff,
    v.msg, SUBJECT, id, `thread${i}`, body]);
}
rows.sort((a, b) => (a[1] + a[2]).localeCompare(b[1] + b[2]));
rows.push(rows[10].slice()); // deliberate duplicate to exercise de-duplication

const LOG_HEADERS = ['Executed At', 'Run Type', 'Emails Scanned', 'New Records',
  'Duplicates Skipped', 'Not Enquiries', 'Failed', 'Status', 'Notes'];
const logs = [['2026-12-28 10:00:12', 'HISTORICAL', 140, 138, 0, 2, 0, 'PARTIAL - run again', ''],
  ['2026-12-28 10:06:40', 'HISTORICAL', 24, 22, 0, 2, 0, 'COMPLETE', '']];
for (let i = 0; i < 30; i++) {
  const at = `2026-12-${i < 15 ? '29' : '30'} ${pad(6 + Math.floor((i % 15) / 2))}:${pad((i % 2) * 30)}:05`;
  const status = i === 9 ? 'ERROR' : i === 20 ? 'COMPLETE WITH FAILURES' : 'SUCCESS';
  logs.push([at, 'INCREMENTAL', 4, i % 6 === 0 ? 1 : 0, i % 6 === 0 ? 3 : 4, 0, i === 20 ? 1 : 0, status,
    i === 9 ? 'Sample error: service unavailable' : '']);
}

const out = path.join(__dirname, '..', 'server', 'data', 'mock');
fs.writeFileSync(path.join(out, 'enquiries.json'), JSON.stringify([HEADERS, ...rows]));
fs.writeFileSync(path.join(out, 'synclogs.json'), JSON.stringify([LOG_HEADERS, ...logs]));
console.log(`Mock data written: ${rows.length} enquiry rows, ${logs.length} log rows`);
