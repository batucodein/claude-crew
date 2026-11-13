// Total of one order line, in cents.
function totalCents(priceCents, qty) {
  if (!Number.isInteger(qty) || qty < 1) throw new Error('qty must be a positive integer')

  return priceCents * qty
}

module.exports = { totalCents }
