const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

async function request(base, url, options = {}) {
  const response = await fetch(base + url, options);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data, headers: response.headers };
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const listener = net.createServer();
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', () => {
      const { port } = listener.address();
      listener.close(error => error ? reject(error) : resolve(port));
    });
  });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitForServer(server, base) {
  for (let attempt = 0; attempt < 30; attempt++) {
    if (server.exitCode !== null) throw new Error('API server exited before starting.');
    try {
      const response = await fetch(`${base}/healthz`);
      if (response.ok) return;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  throw new Error('API server did not start in time.');
}

async function verifyServiceMode(service, route, expectedStatus, excludedRoute) {
  const port = await getFreePort();
  const serviceEnv = { ...process.env, ...env, PORT: String(port), API_SERVICE: service };
  const serviceProcess = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: serviceEnv, stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}`;
  try {
    await waitForServer(serviceProcess, base);
    const response = await request(base, route);
    assert(response.status === expectedStatus, `${service} service did not serve ${route}.`);
    const excludedResponse = await request(base, excludedRoute);
    assert(excludedResponse.status === 404, `${service} service unexpectedly served ${excludedRoute}.`);
  } finally {
    if (serviceProcess.exitCode === null) {
      await new Promise(resolve => {
        serviceProcess.once('exit', resolve);
        serviceProcess.kill();
      });
    }
  }
}

(async () => {
  const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'shopeasy-api-'));
  const port = await getFreePort();
  const env = {
    ...process.env,
    PORT: String(port),
    API_SERVICE: 'all',
    DATABASE_PATH: path.join(testDirectory, 'test.db'),
    JWT_SECRET: 'test-only-secret-with-at-least-thirty-two-characters',
    ADMIN_EMAIL: 'admin@test.local',
    COOKIE_SECURE: 'false'
  };
  let server;

  try {
    const seed = spawnSync(process.execPath, ['seed.js'], { cwd: __dirname, env, encoding: 'utf8' });
    assert(seed.status === 0, `Test database seed failed: ${seed.stderr || seed.stdout}`);

    server = spawn(process.execPath, ['server.js'], { cwd: __dirname, env, stdio: 'ignore' });
    const base = `http://127.0.0.1:${port}`;
    await waitForServer(server, base);

    let response = await request(base, '/api/products');
    assert(response.status === 200 && response.data.length >= 12, 'Public product listing failed.');
    response = await request(base, '/shopeasy.db');
    assert(response.status === 404, 'The SQLite database file was exposed as a static download.');
    response = await request(base, '/server.js');
    assert(response.status === 404, 'Backend source files were exposed as static downloads.');
    response = await request(base, '/api/products?search=headphones&category=Electronics');
    assert(response.status === 200 && response.data.length === 1, 'Product search/filter failed.');
    response = await request(base, '/api/products/1');
    assert(response.status === 200, 'Product details failed.');
    const initialStock = response.data.stock;
    response = await request(base, '/api/cart');
    assert(response.status === 401, 'Unauthenticated cart access was not blocked.');

    async function createAccount(name, email) {
      const signup = await request(base, '/api/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password: 'student123' })
      });
      assert(signup.status === 201, `Signup failed for ${email}.`);
      const login = await fetch(`${base}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'student123' })
      });
      const cookie = login.headers.get('set-cookie');
      assert(login.status === 200 && cookie, `Login cookie missing for ${email}.`);
      return { 'Content-Type': 'application/json', Cookie: cookie.split(';')[0] };
    }

    const studentHeaders = await createAccount('API Student', 'student@test.local');
    const adminHeaders = await createAccount('API Admin', 'admin@test.local');

    response = await request(base, '/api/admin/users', { headers: studentHeaders });
    assert(response.status === 403, 'Non-admin user listing was not blocked.');
    response = await request(base, '/api/admin/users', { headers: adminHeaders });
    assert(response.status === 200 && response.data.length === 2, 'Admin user listing failed.');
    assert(response.data.every(user => !Object.hasOwn(user, 'password_hash')), 'User listing exposed password hashes.');

    response = await request(base, '/api/cart', {
      method: 'POST',
      headers: studentHeaders,
      body: JSON.stringify({ product_id: 1, quantity: 0 })
    });
    assert(response.status === 400, 'Invalid cart quantity was accepted.');

    response = await request(base, '/api/cart', {
      method: 'POST',
      headers: studentHeaders,
      body: JSON.stringify({ product_id: 1, quantity: 2 })
    });
    assert([200, 201].includes(response.status), 'Adding a cart item failed.');
    response = await request(base, '/api/cart', {
      method: 'PUT',
      headers: studentHeaders,
      body: JSON.stringify({ product_id: 1, quantity: 3 })
    });
    assert(response.status === 200, 'Updating cart quantity failed.');
    response = await request(base, '/api/cart', {
      method: 'PUT',
      headers: studentHeaders,
      body: JSON.stringify({ product_id: 1, quantity: 2 })
    });
    assert(response.status === 200, 'Restoring the cart quantity failed.');
    response = await request(base, '/api/cart', {
      method: 'POST',
      headers: studentHeaders,
      body: JSON.stringify({ product_id: 2, quantity: 1 })
    });
    assert([200, 201].includes(response.status), 'Adding a second cart item failed.');
    response = await request(base, '/api/cart/2', { method: 'DELETE', headers: studentHeaders });
    assert(response.status === 200, 'Removing a cart item failed.');
    const otherCart = await request(base, '/api/cart', { headers: adminHeaders });
    assert(otherCart.status === 200 && otherCart.data.items.length === 0, 'Cart data leaked between users.');

    response = await request(base, '/api/orders', {
      method: 'POST',
      headers: studentHeaders,
      body: JSON.stringify({})
    });
    assert(response.status === 400, 'Invalid checkout data was accepted.');

    response = await request(base, '/api/orders', {
      method: 'POST',
      headers: studentHeaders,
      body: JSON.stringify({
        name: 'API Student',
        email: 'student@test.local',
        address: '1 Test Street',
        payment_method: 'Card'
      })
    });
    assert(response.status === 201, 'Checkout failed.');
    assert(response.data.order.itemCount === 2 && response.data.order.order_number, 'Order confirmation summary is incomplete.');
    assert(response.data.order.total_amount === 172.78, 'Order total was not calculated from database prices.');
    response = await request(base, '/api/products/1');
    assert(response.status === 200 && response.data.stock === initialStock - 2, 'Checkout did not deduct product stock.');

    const history = await request(base, '/api/orders', { headers: studentHeaders });
    assert(history.status === 200 && history.data.length === 1, 'Order history failed.');
    assert(history.data[0].address === '1 Test Street', 'Checkout details were not saved with the order.');

    response = await request(base, '/api/admin/products', {
      method: 'POST',
      headers: studentHeaders,
      body: JSON.stringify({ name: 'Forbidden Product', description: 'Test', category: 'Books', price: 1, stock: 2, rating: 4 })
    });
    assert(response.status === 403, 'Non-admin product access was not blocked.');

    response = await request(base, '/api/admin/products', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ name: 'Test Product', description: 'Created by API test', category: 'Books', price: 1, stock: 0, rating: 4 })
    });
    assert(response.status === 201, 'Admin product creation failed for valid zero stock.');
    const productId = response.data.id;
    response = await request(base, `/api/admin/products/${productId}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({ name: 'Updated Test Product', stock: 2 })
    });
    assert(response.status === 200 && response.data.name === 'Updated Test Product', 'Admin product update failed.');
    response = await request(base, `/api/admin/products/${productId}`, {
      method: 'DELETE',
      headers: adminHeaders
    });
    assert(response.status === 200, 'Admin product deletion failed.');

    await verifyServiceMode('auth', '/api/me', 401, '/api/products');
    await verifyServiceMode('products', '/api/products', 200, '/api/cart');
    await verifyServiceMode('cart-orders', '/api/cart', 401, '/api/products');
    await verifyServiceMode('admin', '/api/admin/users', 401, '/api/products');

    console.log('API tests passed: product filters, auth, cart isolation, checkout validation, orders, stock, and admin CRUD.');
  } finally {
    if (server && server.exitCode === null) {
      await new Promise(resolve => {
        server.once('exit', resolve);
        server.kill();
      });
    }
    fs.rmSync(testDirectory, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
