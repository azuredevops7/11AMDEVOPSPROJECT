# ShopEasy Full-Stack E-Commerce Project

## Objective
ShopEasy is a beginner-friendly e-commerce class project that demonstrates authentication, a relational SQLite database, server-side validation, persisted carts, checkout, order history, and admin product management.

## Features
- Product search and category filtering
- Product photos loaded from product image URLs, with emoji fallbacks if a photo is unavailable
- HTTP-only JWT login and signup cookies
- bcrypt password hashing
- User-isolated persistent shopping carts
- Server-calculated 8% tax and database-price checkout
- Transactional order placement with stock and cart updates
- Order history
- `ADMIN_EMAIL`-based admin product management and registered-user listing
- Responsive plain HTML/CSS/JavaScript frontend
- Demo payment-method selection only; no real card data or payment is processed

## Technology stack
- Frontend: HTML5, CSS, browser JavaScript
- Backend: Node.js, Express
- Database: SQLite through `better-sqlite3`
- Security: bcryptjs, signed JWT, cookie-parser

## Complete folder structure
```text
11AMDEVOPS-PROJECT/
├── index.html          # Storefront, account, cart, checkout, and admin UI
├── server.js           # Express API and authentication middleware
├── db.js               # SQLite connection and schema loader
├── schema.sql          # Required tables, foreign keys, constraints, indexes
├── seed.js             # Seeds the initial catalog (14 products, only when empty)
├── test-api.js         # Isolated API, checkout, and admin integration tests
├── Dockerfile          # Builds the API service and gateway images
├── docker-compose.yml  # Runs separate API services with persistent SQLite storage
├── nginx.conf          # Routes browser API requests to the matching service
├── .dockerignore       # Keeps secrets, local databases, and dependencies out of builds
├── shopeasy.db         # Runtime SQLite database (created locally)
├── package.json
├── package-lock.json
├── .env.example
├── .gitignore
└── README.md
```

## Database relationships
- `users.id` is one-to-many with `cart_items.user_id`.
- `users.id` is one-to-many with `orders.user_id`.
- `products.id` is one-to-many with `cart_items.product_id`.
- `orders.id` is one-to-many with `order_items.order_id`.
- `products.id` is related to `order_items.product_id` so historical order items retain the product relationship and an exact `price` snapshot.
- Orders also store the checkout name, email, address, and payment method for the account that placed the order.
- Cart uniqueness `(user_id, product_id)` prevents duplicate cart rows for the same product and account.
- Foreign keys enforce valid linked records and cascade cart/order deletion when a user is deleted.

## Setup
1. Install Node.js 18 or newer.
2. Open a terminal in this folder.
3. Copy `.env.example` to `.env`.
4. Replace `JWT_SECRET` with a long random value.
5. Set `ADMIN_EMAIL` to the email that should receive admin access.
6. Install dependencies:
   ```powershell
   npm install
   ```
7. Create/reset the database and seed 14 products:
   ```powershell
   npm run reset
   ```
8. Start the server:
   ```powershell
   npm start
   ```
9. Open `http://localhost:3000`.

Use a unique secret of at least 32 characters and do not commit `.env`. The configured admin email must sign up through the app to create its account. This is a classroom demo without email verification or real payment processing; do not expose it as a production store.

To create a database without resetting existing data:
```powershell
npm run schema
npm run seed
```
The seed command inserts the sample catalog only when the products table is empty and fills missing sample-product image URLs without overwriting existing product data. `npm run reset` intentionally drops existing project data before reseeding. Sample photos are loaded from Unsplash, so an internet connection is needed to display them; the storefront shows a fallback icon if a photo cannot load.

To run API tests (they use a temporary database and do not alter `shopeasy.db`):
```powershell
npm test
```

## Run with Docker
1. Install Docker Desktop and make sure Docker Compose is available.
2. Copy `.env.example` to `.env`.
3. Edit `.env`: set a unique `JWT_SECRET` of at least 32 characters and choose the `ADMIN_EMAIL`. Keep `.env` private; it is excluded from the Docker build.
4. Build and start the app:
   ```powershell
   docker compose up --build -d
   ```
   Compose builds separate `shopeasy-auth`, `shopeasy-products`, `shopeasy-cart-orders`, and `shopeasy-admin` images, plus the gateway image. It seeds the sample products only if the database is empty and stores the shared SQLite database in the persistent `shopeasy-data` volume. The gateway preserves the existing `/api/...` URLs used by the frontend.
5. Open `http://localhost:8081`. To inspect startup output, run `docker compose logs -f`.
6. Stop the app with `docker compose down`. The named database volume is retained. To permanently remove the saved database and orders, run `docker compose down --volumes`.

The API containers listen on port `3000` internally; only the gateway is published on host port `8081` by default. Change the host port with `HOST_PORT` in `.env`. To build one API image separately, use `docker build --target products -t shopeasy-products:latest .` (replace `products` with `auth`, `cart-orders`, or `admin`). On EC2, add an inbound TCP `8081` rule to the instance's security group, preferably limited to your IP address. For deployment behind HTTPS, set `COOKIE_SECURE=true` and terminate TLS at a trusted reverse proxy.

## API routes
| Method | Route | Access |
|---|---|---|
| POST | `/api/signup` | Public |
| POST | `/api/login` | Public |
| POST | `/api/logout` | Public |
| GET | `/api/me` | Login required |
| GET | `/api/products` | Public |
| GET | `/api/products/:id` | Public |
| GET/POST/PUT/DELETE | `/api/cart` | Login required |
| DELETE | `/api/cart/:productId` | Login required |
| POST/GET | `/api/orders` | Login required |
| POST | `/api/admin/products` | Admin |
| PUT/DELETE | `/api/admin/products/:id` | Admin |
| GET | `/api/admin/users` | Admin |

## Admin setup
Sign up using the exact email configured in `ADMIN_EMAIL`. The application compares the signed-in user's email to that environment value; no role column is added to the `users` table.
The admin account page lists user IDs, names, email addresses, and signup dates. It never returns password hashes.

## Five viva questions
1. **Why is password information stored as `password_hash`?**  
   The database stores bcrypt output, not the plaintext password, so a leaked database is less likely to reveal credentials.

2. **Why must product price and stock be checked on the server?**  
   Browser values can be changed by a user. Checkout reads current prices and stock from SQLite and rejects invalid or insufficient-stock requests.

3. **Why does the schema use foreign keys?**  
   Foreign keys enforce that carts and orders refer to real users and products, preserving data integrity and supported cascade behavior.

4. **How does checkout prevent partial order updates?**  
   `better-sqlite3` wraps order creation, order-item insertion, stock deduction, and cart clearing in one transaction. If validation or an SQL operation fails, the transaction rolls back.

5. **How is account isolation implemented?**  
   The JWT identifies the user in a signed HttpOnly cookie. Cart and order SQL queries include `WHERE user_id = ?`, so one account cannot read or change another account's data.
