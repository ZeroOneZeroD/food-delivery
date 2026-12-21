import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('customer','restaurant','rider','admin')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS restaurants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  cuisine TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  is_open INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS menu_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  restaurant_id INTEGER NOT NULL REFERENCES restaurants(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  is_available INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES users(id),
  restaurant_id INTEGER NOT NULL REFERENCES restaurants(id),
  rider_id INTEGER REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'placed',
  subtotal_cents INTEGER NOT NULL,
  delivery_fee_cents INTEGER NOT NULL,
  total_cents INTEGER NOT NULL,
  delivery_address TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  menu_item_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0)
);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_restaurant ON orders(restaurant_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
`;

export function openDb(path = process.env.DB_PATH || 'data.db') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}

export function seedIfEmpty(db) {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  if (n > 0) return false;

  const addUser = db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)');
  const addRest = db.prepare('INSERT INTO restaurants (owner_id,name,cuisine,description) VALUES (?,?,?,?)');
  const addItem = db.prepare('INSERT INTO menu_items (restaurant_id,name,description,price_cents) VALUES (?,?,?,?)');

  addUser.run('Admin', 'admin@demo.com', hashPassword('admin123'), 'admin');
  addUser.run('Amina Customer', 'customer@demo.com', hashPassword('demo123'), 'customer');
  addUser.run('Rider Joe', 'rider@demo.com', hashPassword('demo123'), 'rider');

  const o1 = addUser.run('Mama Oliech', 'mama@demo.com', hashPassword('demo123'), 'restaurant').lastInsertRowid;
  const r1 = addRest.run(o1, "Mama Oliech's Kitchen", 'Kenyan', 'Home-style Kenyan classics, cooked fresh.').lastInsertRowid;
  addItem.run(r1, 'Nyama Choma (500g)', 'Grilled goat with kachumbari', 85000);
  addItem.run(r1, 'Ugali & Sukuma Wiki', 'Maize meal with braised greens', 25000);
  addItem.run(r1, 'Pilau', 'Spiced rice with beef', 45000);
  addItem.run(r1, 'Chapati (2 pcs)', 'Soft layered flatbread', 8000);

  const o2 = addUser.run('Luigi Rossi', 'luigi@demo.com', hashPassword('demo123'), 'restaurant').lastInsertRowid;
  const r2 = addRest.run(o2, 'Pizza Luigi', 'Italian', 'Wood-fired pizza and fresh pasta.').lastInsertRowid;
  addItem.run(r2, 'Margherita', 'Tomato, mozzarella, basil', 70000);
  addItem.run(r2, 'Pepperoni', 'Pepperoni and mozzarella', 85000);
  addItem.run(r2, 'Spaghetti Bolognese', 'Slow-cooked beef ragu', 65000);
  addItem.run(r2, 'Tiramisu', 'Classic coffee dessert', 30000);

  return true;
}
