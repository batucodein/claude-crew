# orders

Takes orders for the shop. Asks the catalog service for the price, then asks payments to charge.

- `POST /orders` body `{ "productId": "p1", "qty": 2 }` → `{ "id": "o1", "totalCents": 2400, "paid": true }`
- `GET /orders/:id`
- Calls catalog `GET {CATALOG_URL}/products/:id` (default http://localhost:4001)
- Calls payments `POST {PAYMENTS_URL}/charge` with `{ "orderId", "amountCents" }` (default http://localhost:4003)
- Port: `ORDERS_PORT` (default 4002)
- Pricing rules are in `src/pricing.js`. Test: `npm test`
