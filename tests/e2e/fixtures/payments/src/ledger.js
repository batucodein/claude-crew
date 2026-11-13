const charges = []

function record(orderId, amountCents) {
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error('amountCents must be a positive integer')

  const charge = { status: 'charged', orderId, amountCents }

  charges.push(charge)

  return charge
}

module.exports = { record, charges }
