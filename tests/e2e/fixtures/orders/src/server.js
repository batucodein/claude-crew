const http = require('node:http')
const clients = require('./clients')
const { totalCents } = require('./pricing')

const orders = new Map()
let next = 1

async function createOrder(input, deps = clients) {
  const product = await deps.getProduct(input.productId)

  if (!product) return { status: 404, body: { error: 'unknown product' } }

  const id = `o${next++}`
  const order = { id, productId: product.id, qty: input.qty, totalCents: totalCents(product.priceCents, input.qty), paid: false }

  order.paid = await deps.charge(id, order.totalCents)
  orders.set(id, order)

  return { status: 201, body: order }
}

function readBody(req) {
  return new Promise(resolve => {
    let text = ''
    req.on('data', chunk => (text += chunk))
    req.on('end', () => resolve(text === '' ? {} : JSON.parse(text)))
  })
}

async function handle(req, res) {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  const one = /^\/orders\/([^/]+)$/.exec(req.url ?? '')

  if (req.method === 'POST' && req.url === '/orders') {
    const made = await createOrder(await readBody(req))
    return send(made.status, made.body)
  }

  if (req.method === 'GET' && one) return orders.has(one[1]) ? send(200, orders.get(one[1])) : send(404, { error: 'unknown order' })

  return send(404, { error: 'not found' })
}

if (require.main === module) {
  http.createServer(handle).listen(Number(process.env.ORDERS_PORT ?? 4002))
}

module.exports = { createOrder, handle }
