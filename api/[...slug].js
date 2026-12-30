// Vercel serverless entry: every /api/* request is handled by the same code as the local server.
const { createServer } = require('../server/index');

const server = createServer();
module.exports = (req, res) => server.emit('request', req, res);
