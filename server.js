require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const { db, applySchema } = require('./db');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const API_SERVICE = process.env.API_SERVICE || 'all';
const JWT_SECRET = (process.env.JWT_SECRET || '').trim();
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const COOKIE_SECURE = process.env.COOKIE_SECURE === 'true';

const clean = value => typeof value === 'string' ? value.trim() : '';
const validEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const categories = ['Electronics', 'Clothing', 'Books', 'Accessories'];
const integer = value => Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const nonNegativeInteger = value => Number.isInteger(Number(value)) && Number(value) >= 0 ? Number(value) : null;
const realNumber = value => Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
const apiServices = ['all', 'auth', 'products', 'cart-orders', 'admin'];

if (!apiServices.includes(API_SERVICE)) {
  throw new Error(`API_SERVICE must be one of: ${apiServices.join(', ')}.`);
}

if (JWT_SECRET.length < 32 || /replace|example|development/i.test(JWT_SECRET)) {
  throw new Error('Set JWT_SECRET in .env to a random value of at least 32 characters.');
}
if (!validEmail(ADMIN_EMAIL)) {
  throw new Error('Set ADMIN_EMAIL in .env to the account that should manage products.');
}

applySchema();
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.get('/healthz', (req, res) => res.json({ status: 'ok', service: API_SERVICE }));

function cookieOptions() {
  return { httpOnly: true, sameSite: 'lax', secure: COOKIE_SECURE, maxAge: 24 * 60 * 60 * 1000, path: '/' };
}

function authRequired(req, res, next) {
  const token = req.cookies && req.cookies.auth;
  if (!token) return res.status(401).json({ error: 'Please log in.' });
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Your login session is invalid or expired.' });
  }
  const user = db.prepare('SELECT id, name, email, created_at FROM users WHERE id = ?').get(payload.id);
  if (!user) return res.status(401).json({ error: 'Account no longer exists.' });
  req.user = user;
  next();
}

function adminRequired(req, res, next) {
  if (req.user.email.toLowerCase() !== ADMIN_EMAIL) {
    return res.status(403).json({ error: 'Administrator access required.' });
  }
  next();
}

if (API_SERVICE === 'all' || API_SERVICE === 'auth') {
app.post('/api/signup', (req, res) => {
  const name = clean(req.body.name);
  const email = clean(req.body.email).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (name.length < 2 || name.length > 80) return res.status(400).json({ error: 'Name must be 2 to 80 characters.' });
  if (!validEmail(email) || email.length > 120) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (password.length < 8 || password.length > 72) return res.status(400).json({ error: 'Password must be 8 to 72 characters.' });
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (exists) return res.status(409).json({ error: 'An account with this email already exists.' });
  const password_hash = bcrypt.hashSync(password, 12);
  const result = db.prepare('INSERT INTO users(name, email, password_hash) VALUES (?, ?, ?)').run(name, email, password_hash);
  const user = db.prepare('SELECT id, name, email, created_at FROM users WHERE id = ?').get(result.lastInsertRowid);
  const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '1d' });
  res.cookie('auth', token, cookieOptions()).status(201).json({ user, isAdmin: user.email.toLowerCase() === ADMIN_EMAIL });
});

app.post('/api/login', (req, res) => {
  const email = clean(req.body.email).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!validEmail(email) || !password) return res.status(400).json({ error: 'Email and password are required.' });
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  const user = { id: row.id, name: row.name, email: row.email, created_at: row.created_at };
  const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '1d' });
  res.cookie('auth', token, cookieOptions()).json({ user, isAdmin: user.email.toLowerCase() === ADMIN_EMAIL });
});

app.post('/api/logout', (req, res) => {
  res.clearCookie('auth', { httpOnly: true, sameSite: 'lax', secure: COOKIE_SECURE, path: '/' });
  res.json({ message: 'Logged out.' });
});

app.get('/api/me', authRequired, (req, res) => {
  res.json({ user: req.user, isAdmin: req.user.email.toLowerCase() === ADMIN_EMAIL });
});
}

if (API_SERVICE === 'all' || API_SERVICE === 'products') {
app.get('/api/products', (req, res) => {
  const search = clean(req.query.search).toLowerCase();
  const category = clean(req.query.category);
  let sql = 'SELECT * FROM products WHERE 1 = 1';
  const params = [];
  if (search) {
    sql += ' AND (lower(name) LIKE ? OR lower(description) LIKE ?)';
    params.push(`%${search}%`, `%${search}%`);
  }
  if (category && category.toLowerCase() !== 'all') {
    sql += ' AND lower(category) = ?';
    params.push(category.toLowerCase());
  }
  sql += ' ORDER BY id';
  res.json(db.prepare(sql).all(...params));
});

app.get('/api/products/:id', (req, res) => {
  const id = integer(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid product ID.' });
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  res.json(product);
});
}

if (API_SERVICE === 'all' || API_SERVICE === 'cart-orders') {
app.get('/api/cart', authRequired, (req, res) => {
  const items = db.prepare(`
    SELECT c.product_id, c.quantity, p.name, p.price, p.category, p.stock, p.image_url
    FROM cart_items c JOIN products p ON p.id = c.product_id
    WHERE c.user_id = ? ORDER BY c.id
  `).all(req.user.id);
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const tax = Math.round(subtotal * 0.08 * 100) / 100;
  res.json({ items, subtotal: Math.round(subtotal * 100) / 100, tax, total: Math.round((subtotal + tax) * 100) / 100 });
});

app.post('/api/cart', authRequired, (req, res) => {
  const productId = integer(req.body.product_id);
  const quantity = req.body.quantity === undefined ? 1 : integer(req.body.quantity);
  if (!productId || quantity > 100) return res.status(400).json({ error: 'Valid product_id and quantity are required.' });
  const product = db.prepare('SELECT id, stock FROM products WHERE id = ?').get(productId);
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  const existing = db.prepare('SELECT quantity FROM cart_items WHERE user_id = ? AND product_id = ?').get(req.user.id, productId);
  const nextQuantity = (existing ? existing.quantity : 0) + quantity;
  if (nextQuantity > product.stock) return res.status(400).json({ error: `Only ${product.stock} item(s) are available.` });
  if (existing) {
    db.prepare('UPDATE cart_items SET quantity = ? WHERE user_id = ? AND product_id = ?').run(nextQuantity, req.user.id, productId);
  } else {
    db.prepare('INSERT INTO cart_items(user_id, product_id, quantity) VALUES (?, ?, ?)').run(req.user.id, productId, quantity);
  }
  res.status(existing ? 200 : 201).json({ message: 'Cart updated.' });
});

app.put('/api/cart', authRequired, (req, res) => {
  const productId = integer(req.body.product_id);
  const quantity = integer(req.body.quantity);
  if (!productId || !quantity || quantity > 100) return res.status(400).json({ error: 'Valid product_id and quantity are required.' });
  const product = db.prepare('SELECT stock FROM products WHERE id = ?').get(productId);
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  if (quantity > product.stock) return res.status(400).json({ error: `Only ${product.stock} item(s) are available.` });
  const result = db.prepare('UPDATE cart_items SET quantity = ? WHERE user_id = ? AND product_id = ?').run(quantity, req.user.id, productId);
  if (!result.changes) return res.status(404).json({ error: 'Cart item not found.' });
  res.json({ message: 'Cart quantity updated.' });
});

app.delete('/api/cart', authRequired, (req, res) => {
  db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(req.user.id);
  res.json({ message: 'Cart cleared.' });
});

app.delete('/api/cart/:productId', authRequired, (req, res) => {
  const productId = integer(req.params.productId);
  if (!productId) return res.status(400).json({ error: 'Invalid product ID.' });
  const result = db.prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?').run(req.user.id, productId);
  if (!result.changes) return res.status(404).json({ error: 'Cart item not found.' });
  res.json({ message: 'Cart updated.' });
});

// Checkout and order history
app.post('/api/orders', authRequired, (req, res) => {
  const customerName = clean(req.body.name);
  const email = clean(req.body.email).toLowerCase();
  const address = clean(req.body.address);
  const paymentMethod = clean(req.body.payment_method);
  const paymentMethods = ['Card', 'Cash on Delivery', 'Digital Wallet'];
  if (customerName.length < 2 || customerName.length > 80) {
    return res.status(400).json({ error: 'Name must be 2 to 80 characters.' });
  }
  if (!validEmail(email) || email.length > 120) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }
  if (address.length < 5 || address.length > 300) {
    return res.status(400).json({ error: 'Address must be 5 to 300 characters.' });
  }
  if (!paymentMethods.includes(paymentMethod)) {
    return res.status(400).json({ error: 'Choose a valid payment method.' });
  }

  const placeOrder = db.transaction(() => {
    const cartItems = db.prepare(`
      SELECT c.product_id, c.quantity, p.name, p.price, p.stock
      FROM cart_items c JOIN products p ON p.id = c.product_id
      WHERE c.user_id = ? ORDER BY c.id
    `).all(req.user.id);
    if (!cartItems.length) throw Object.assign(new Error('Your cart is empty.'), { status: 400, code: 'EMPTY_CART' });
    for (const item of cartItems) {
      if (item.quantity > item.stock) throw Object.assign(new Error(`Insufficient stock for ${item.name}.`), { status: 400, code: 'STOCK' });
    }
    let subtotal = 0;
    for (const item of cartItems) subtotal += item.price * item.quantity;
    const tax = Math.round(subtotal * 0.08 * 100) / 100;
    const total = Math.round((subtotal + tax) * 100) / 100;
    const order = db.prepare(`INSERT INTO orders
      (user_id, total_amount, tax, status, customer_name, email, address, payment_method)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(req.user.id, total, tax, 'Confirmed', customerName, email, address, paymentMethod);
    const insertItem = db.prepare('INSERT INTO order_items(order_id, product_id, quantity, price) VALUES (?, ?, ?, ?)');
    const updateStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
    for (const item of cartItems) {
      insertItem.run(order.lastInsertRowid, item.product_id, item.quantity, item.price);
      updateStock.run(item.quantity, item.product_id);
    }
    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(req.user.id);
    return {
      id: order.lastInsertRowid,
      order_number: `SE-${order.lastInsertRowid}`,
      subtotal: Math.round(subtotal * 100) / 100,
      total_amount: total,
      tax,
      status: 'Confirmed',
      payment_method: paymentMethod,
      itemCount: cartItems.reduce((n, i) => n + i.quantity, 0),
      items: cartItems.map(item => ({ name: item.name, quantity: item.quantity, price: item.price }))
    };
  });
  try {
    res.status(201).json({ message: 'Order placed successfully.', order: placeOrder() });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Order transaction failed:', error);
    res.status(500).json({ error: 'Unable to place order.' });
  }
});

app.get('/api/orders', authRequired, (req, res) => {
  const orders = db.prepare(`SELECT id, total_amount, tax, status, customer_name, email,
    address, payment_method, created_at FROM orders WHERE user_id = ? ORDER BY id DESC`).all(req.user.id);
  const itemQuery = db.prepare(`
    SELECT oi.quantity, oi.price, p.name, p.category
    FROM order_items oi JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = ?
  `);
  res.json(orders.map(order => ({ ...order, items: itemQuery.all(order.id) })));
});
}

if (API_SERVICE === 'all' || API_SERVICE === 'admin') {
app.get('/api/admin/users', authRequired, adminRequired, (req, res) => {
  const users = db.prepare(`
    SELECT id, name, email, created_at
    FROM users
    ORDER BY created_at DESC, id DESC
  `).all();
  res.json(users);
});

app.post('/api/admin/products', authRequired, adminRequired, (req, res) => {
  const name = clean(req.body.name);
  const description = clean(req.body.description);
  const category = clean(req.body.category);
  const image_url = clean(req.body.image_url);
  const price = realNumber(req.body.price);
  const stock = req.body.stock === undefined ? null : nonNegativeInteger(req.body.stock);
  const rating = realNumber(req.body.rating);
  if (name.length < 2 || name.length > 120 || !description || !categories.includes(category)) {
    return res.status(400).json({ error: 'Enter a name, description, and one of the supported categories.' });
  }
  if (price === null || price > 1000000 || stock === null || stock > 100000 || rating === null || rating > 5) {
    return res.status(400).json({ error: 'Use valid price, stock, and rating values.' });
  }
  const result = db.prepare('INSERT INTO products(name, description, price, category, image_url, stock, rating) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(name, description, price, category, image_url, stock, rating);
  res.status(201).json(db.prepare('SELECT * FROM products WHERE id = ?').get(result.lastInsertRowid));
});

app.put('/api/admin/products/:id', authRequired, adminRequired, (req, res) => {
  const id = integer(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid product ID.' });
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Product not found.' });
  const name = clean(req.body.name) || existing.name;
  const description = clean(req.body.description) || existing.description;
  const category = req.body.category === undefined ? existing.category : clean(req.body.category);
  const image_url = req.body.image_url === undefined ? existing.image_url : clean(req.body.image_url);
  const price = req.body.price === undefined ? existing.price : realNumber(req.body.price);
  const stock = req.body.stock === undefined ? existing.stock : nonNegativeInteger(req.body.stock);
  const rating = req.body.rating === undefined ? existing.rating : realNumber(req.body.rating);
  if (name.length < 2 || name.length > 120 || !categories.includes(category) || price === null || price > 1000000 || stock === null || stock > 100000 || rating === null || rating > 5) {
    return res.status(400).json({ error: 'Use valid product fields.' });
  }
  db.prepare('UPDATE products SET name=?, description=?, price=?, category=?, image_url=?, stock=?, rating=? WHERE id=?')
    .run(name, description, price, category, image_url, stock, rating, id);
  res.json(db.prepare('SELECT * FROM products WHERE id = ?').get(id));
});

app.delete('/api/admin/products/:id', authRequired, adminRequired, (req, res) => {
  const id = integer(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid product ID.' });
  const hasOrders = db.prepare('SELECT 1 FROM order_items WHERE product_id = ? LIMIT 1').get(id);
  if (hasOrders) return res.status(409).json({ error: 'Cannot delete a product referenced by order history.' });
  const result = db.prepare('DELETE FROM products WHERE id = ?').run(id);
  if (!result.changes) return res.status(404).json({ error: 'Product not found.' });
  res.json({ message: 'Product deleted.' });
});
}

if (API_SERVICE === 'all') {
  app.get(['/', '/index.html'], (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
}

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found.' });
});

app.listen(PORT, () => {
  console.log(`ShopEasy running at http://localhost:${PORT}`);
});
