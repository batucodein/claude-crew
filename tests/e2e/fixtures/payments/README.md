# payments

Charges customers. Only the orders service calls it.

- `POST /charge` body `{ "orderId": "o1", "amountCents": 2400 }` → `{ "status": "charged", "orderId": "o1", "amountCents": 2400 }`
- Refuses amounts that are not positive integers (400).
- Port: `PAYMENTS_PORT` (default 4003)
- Ledger of charges is in memory (`src/ledger.js`). Test: `npm test`
