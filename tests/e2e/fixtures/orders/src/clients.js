const CATALOG_URL = process.env.CATALOG_URL ?? 'http://localhost:4001'
const PAYMENTS_URL = process.env.PAYMENTS_URL ?? 'http://localhost:4003'

async function getProduct(id) {
  const res = await fetch(`${CATALOG_URL}/products/${encodeURIComponent(id)}`)

  return res.ok ? res.json() : null
}

async function charge(orderId, amountCents) {
  const res = await fetch(`${PAYMENTS_URL}/charge`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ orderId, amountCents }),
  })

  return res.ok
}

module.exports = { getProduct, charge }
