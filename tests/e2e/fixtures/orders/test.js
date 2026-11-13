const assert = require('node:assert')
const { totalCents } = require('./src/pricing')
const { createOrder } = require('./src/server')

assert.strictEqual(totalCents(1200, 2), 2400)
assert.throws(() => totalCents(1200, 0))

const deps = { getProduct: async id => (id === 'p1' ? { id: 'p1', priceCents: 1200 } : null), charge: async () => true }

createOrder({ productId: 'p1', qty: 2 }, deps).then(made => {
  assert.strictEqual(made.status, 201)
  assert.strictEqual(made.body.totalCents, 2400)
  assert.strictEqual(made.body.paid, true)
  console.log('orders: ok')
})
