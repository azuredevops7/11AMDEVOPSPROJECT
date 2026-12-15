const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

const dbPath = process.env.DATABASE_PATH || path.join(__dirname, 'shopeasy.db');
const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

function applySchema() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  db.exec(sql);
  // Keep existing classroom databases compatible after adding checkout fields.
  const orderColumns = new Set(db.pragma('table_info(orders)').map(column => column.name));
  if (!orderColumns.has('customer_name')) db.exec("ALTER TABLE orders ADD COLUMN customer_name TEXT NOT NULL DEFAULT ''");
  if (!orderColumns.has('email')) db.exec("ALTER TABLE orders ADD COLUMN email TEXT NOT NULL DEFAULT ''");
  if (!orderColumns.has('address')) db.exec("ALTER TABLE orders ADD COLUMN address TEXT NOT NULL DEFAULT ''");
  if (!orderColumns.has('payment_method')) db.exec("ALTER TABLE orders ADD COLUMN payment_method TEXT NOT NULL DEFAULT ''");
  return db;
}

if (process.argv[2] === 'schema') applySchema();
if (process.argv[2] === 'reset') {
  db.exec('DROP TABLE IF EXISTS order_items; DROP TABLE IF EXISTS orders; DROP TABLE IF EXISTS cart_items; DROP TABLE IF EXISTS products; DROP TABLE IF EXISTS users;');
  applySchema();
  console.log('Database reset.');
  db.close();
}

module.exports = { db, applySchema };
