# catalog

Product catalog of the shop. Other services ask it for prices.

- `GET /products/:id` → `{ "id": "p1", "name": "Mug", "priceCents": 1200 }`, 404 when unknown
- Port: `CATALOG_PORT` (default 4001)
- Data lives in `src/products.js` (in memory).
- Test: `npm test`
