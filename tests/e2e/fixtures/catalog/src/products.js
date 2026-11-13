const products = {
  p1: { id: 'p1', name: 'Mug', priceCents: 1200 },
  p2: { id: 'p2', name: 'Poster', priceCents: 2500 },
  p3: { id: 'p3', name: 'Sticker pack', priceCents: 400 },
}

function findProduct(id) {
  return products[id] ?? null
}

module.exports = { findProduct }
