// Vercel serverless entry. vercel.json rewrites every /api/<path> request here as /api/index?__p=<path>,
// and the original path is restored below, so nested routes such as /api/enquiries/<id> work.
const { createServer } = require('../server/index');

const server = createServer();

module.exports = (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.searchParams.has('__p')) {
    const path = url.searchParams.get('__p');
    url.searchParams.delete('__p');
    const segments = path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
    const rest = url.searchParams.toString();
    req.url = `/api/${segments}${rest ? `?${rest}` : ''}`;
  }
  return server.emit('request', req, res);
};
