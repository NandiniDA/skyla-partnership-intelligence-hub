const fs = require('fs');
const path = require('path');

const read = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'mock', name), 'utf8'));

module.exports = {
  name: 'mock',
  async load() {
    return { enquiries: read('enquiries.json'), logs: read('synclogs.json') };
  },
};
