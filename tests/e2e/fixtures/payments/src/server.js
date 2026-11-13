const http = require('node:http')
const { record } = require('./ledger')

function handle(req, res) {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  }

  if (req.method !== 'POST' || req.url !== '/charge') return send(404, { error: 'not found' })

  let text = ''
  req.on('data', chunk => (text += chunk))
  req.on('end', () => {
    try {
      const { orderId, amountCents } = JSON.parse(text)

      send(200, record(orderId, amountCents))
    } catch (error) {
      send(400, { error: String(error.message ?? error) })
    }
  })
}

if (require.main === module) {
  http.createServer(handle).listen(Number(process.env.PAYMENTS_PORT ?? 4003))
}

module.exports = { handle }
