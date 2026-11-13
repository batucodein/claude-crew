const http = require('node:http')
const { findProduct } = require('./products')

function handle(req, res) {
  const match = /^\/products\/([^/]+)$/.exec(req.url ?? '')

  if (req.method === 'GET' && match) {
    const product = findProduct(match[1])

    res.writeHead(product ? 200 : 404, { 'content-type': 'application/json' })
    res.end(JSON.stringify(product ?? { error: 'unknown product' }))
    return
  }

  res.writeHead(404, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ error: 'not found' }))
}

if (require.main === module) {
  http.createServer(handle).listen(Number(process.env.CATALOG_PORT ?? 4001))
}

module.exports = { handle }
