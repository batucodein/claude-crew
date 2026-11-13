const assert = require('node:assert')
const { record } = require('./src/ledger')

assert.deepStrictEqual(record('o1', 2400), { status: 'charged', orderId: 'o1', amountCents: 2400 })
assert.throws(() => record('o2', 0))
console.log('payments: ok')
