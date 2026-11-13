const assert = require('node:assert')
const { findProduct } = require('./src/products')

assert.strictEqual(findProduct('p1').priceCents, 1200)
assert.strictEqual(findProduct('nope'), null)
console.log('catalog: ok')
