import express from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, seedIfEmpty, hashPassword, verifyPassword } from './db.js';

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production');
}
const DELIVERY_FEE_CENTS = 15000;
const PORT = process.env.PORT || 4000;

export function createApp(db) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  // ---------- helpers ----------
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const httpError = (status, message) => Object.assign(new Error(message), { status });

  const signToken = (user) => jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
  const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

  function authenticate(req, _res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : req.query.token;
    if (!token) return next(httpError(401, 'Not signed in'));
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.id);
      if (!user) throw new Error('no user');
      req.user = user;
      next();
    } catch {
      next(httpError(401, 'Invalid or expired session'));
    }
  }
  const requireRole = (...roles) => (req, _res, next) =>
    roles.includes(req.user.role) ? next() : next(httpError(403, 'Not allowed for your role'));

  const myRestaurant = (userId) => db.prepare('SELECT * FROM restaurants WHERE owner_id = ?').get(userId);

  function loadOrder(id) {
    const o = db.prepare(`
      SELECT o.*, r.name AS restaurant_name, r.owner_id AS restaurant_owner_id,
             c.name AS customer_name, d.name AS rider_name
      FROM orders o
      JOIN restaurants r ON r.id = o.restaurant_id
      JOIN users c ON c.id = o.customer_id
      LEFT JOIN users d ON d.id = o.rider_id
      WHERE o.id = ?`).get(id);
    if (!o) return null;
    o.items = db.prepare('SELECT name, price_cents, quantity FROM order_items WHERE order_id = ?').all(id);
    return o;
  }
  function loadOrders(where, ...params) {
    const ids = db.prepare(`SELECT o.id FROM orders o WHERE ${where} ORDER BY o.id DESC`).all(...params);
    return ids.map((r) => loadOrder(r.id));
  }

  // ---------- live events (SSE) ----------
  const clients = new Set(); // { res, user }
  function broadcast(order) {
    const payload = `data: ${JSON.stringify({ type: 'order', orderId: order.id, status: order.status })}\n\n`;
    for (const c of clients) {
      const u = c.user;
      const relevant =
        u.role === 'admin' ||
        u.role === 'rider' ||
        u.id === order.customer_id ||
        u.id === order.restaurant_owner_id;
      if (relevant) c.res.write(payload);
    }
  }

  app.get('/api/events', authenticate, (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.flushHeaders();
    res.write(': connected\n\n');
    const client = { res, user: req.user };
    clients.add(client);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => {
      clearInterval(ping);
      clients.delete(client);
    });
  });

  // ---------- auth ----------
  app.post('/api/auth/register', wrap((req, res) => {
    const { name, email, password, role = 'customer', restaurantName, cuisine } = req.body || {};
    if (!name || !email || !password) throw httpError(400, 'Name, email and password are required');
    if (password.length < 6) throw httpError(400, 'Password must be at least 6 characters');
    if (!['customer', 'restaurant', 'rider'].includes(role)) throw httpError(400, 'Invalid role');
    const exists = db.prepare('SELECT 1 FROM users WHERE email = ?').get(email.toLowerCase());
    if (exists) throw httpError(409, 'That email is already registered');

    const id = Number(db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)')
      .run(name.trim(), email.toLowerCase().trim(), hashPassword(password), role).lastInsertRowid);
    if (role === 'restaurant') {
      db.prepare('INSERT INTO restaurants (owner_id,name,cuisine) VALUES (?,?,?)')
        .run(id, (restaurantName || `${name}'s Kitchen`).trim(), (cuisine || '').trim());
    }
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    res.status(201).json({ token: signToken(user), user: publicUser(user) });
  }));

  app.post('/api/auth/login', wrap((req, res) => {
    const { email, password } = req.body || {};
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get((email || '').toLowerCase().trim());
    if (!user || !verifyPassword(password || '', user.password_hash)) throw httpError(401, 'Wrong email or password');
    res.json({ token: signToken(user), user: publicUser(user) });
  }));

  app.get('/api/auth/me', authenticate, (req, res) => res.json({ user: publicUser(req.user) }));

  // ---------- customer: browse ----------
  app.get('/api/restaurants', authenticate, (_req, res) => {
    res.json(db.prepare('SELECT id,name,cuisine,description,is_open FROM restaurants WHERE is_active = 1 ORDER BY name').all());
  });

  app.get('/api/restaurants/:id', authenticate, wrap((req, res) => {
    const r = db.prepare('SELECT id,name,cuisine,description,is_open FROM restaurants WHERE id = ? AND is_active = 1').get(req.params.id);
    if (!r) throw httpError(404, 'Restaurant not found');
    r.menu = db.prepare('SELECT id,name,description,price_cents,is_available FROM menu_items WHERE restaurant_id = ? ORDER BY id').all(r.id);
    res.json(r);
  }));

  // ---------- orders ----------
  app.post('/api/orders', authenticate, requireRole('customer'), wrap((req, res) => {
    const { restaurantId, items, deliveryAddress, note = '' } = req.body || {};
    if (!deliveryAddress || !deliveryAddress.trim()) throw httpError(400, 'Delivery address is required');
    if (!Array.isArray(items) || items.length === 0) throw httpError(400, 'Your cart is empty');

    const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ? AND is_active = 1').get(restaurantId);
    if (!restaurant) throw httpError(404, 'Restaurant not found');
    if (!restaurant.is_open) throw httpError(409, 'This restaurant is closed right now');

    // Prices always come from the database, never from the client.
    const lines = [];
    for (const it of items) {
      const qty = Number(it.quantity);
      if (!Number.isInteger(qty) || qty < 1 || qty > 50) throw httpError(400, 'Invalid quantity');
      const m = db.prepare('SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ?').get(it.menuItemId, restaurant.id);
      if (!m) throw httpError(400, 'An item in your cart does not belong to this restaurant');
      if (!m.is_available) throw httpError(409, `${m.name} is currently unavailable`);
      lines.push({ m, qty });
    }
    const subtotal = lines.reduce((s, l) => s + l.m.price_cents * l.qty, 0);
    const total = subtotal + DELIVERY_FEE_CENTS;

    db.exec('BEGIN');
    let orderId;
    try {
      orderId = Number(db.prepare(`INSERT INTO orders
        (customer_id,restaurant_id,subtotal_cents,delivery_fee_cents,total_cents,delivery_address,note)
        VALUES (?,?,?,?,?,?,?)`)
        .run(req.user.id, restaurant.id, subtotal, DELIVERY_FEE_CENTS, total, deliveryAddress.trim(), String(note).slice(0, 300)).lastInsertRowid);
      const addLine = db.prepare('INSERT INTO order_items (order_id,menu_item_id,name,price_cents,quantity) VALUES (?,?,?,?,?)');
      for (const l of lines) addLine.run(orderId, l.m.id, l.m.name, l.m.price_cents, l.qty);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    const order = loadOrder(orderId);
    broadcast(order);
    res.status(201).json(order);
  }));

  app.get('/api/orders/mine', authenticate, requireRole('customer'), (req, res) => {
    res.json(loadOrders('o.customer_id = ?', req.user.id));
  });

  // Restaurant moves an order forward. The server owns the rules.
  const RESTAURANT_TRANSITIONS = {
    placed: ['accepted', 'rejected'],
    accepted: ['preparing'],
    preparing: ['ready'],
  };

  app.post('/api/orders/:id/status', authenticate, requireRole('restaurant'), wrap((req, res) => {
    const order = loadOrder(req.params.id);
    const rest = myRestaurant(req.user.id);
    if (!order || !rest || order.restaurant_id !== rest.id) throw httpError(404, 'Order not found');
    const next = req.body?.status;
    if (!(RESTAURANT_TRANSITIONS[order.status] || []).includes(next)) {
      throw httpError(409, `Cannot move an order from "${order.status}" to "${next}"`);
    }
    // Guard on the current status so two quick clicks cannot both apply.
    const r = db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ? AND status = ?")
      .run(next, order.id, order.status);
    if (r.changes === 0) throw httpError(409, 'Order was just updated, please refresh');
    const updated = loadOrder(order.id);
    broadcast(updated);
    res.json(updated);
  }));

  app.post('/api/orders/:id/cancel', authenticate, requireRole('customer', 'admin'), wrap((req, res) => {
    const order = loadOrder(req.params.id);
    if (!order) throw httpError(404, 'Order not found');
    const isAdmin = req.user.role === 'admin';
    if (!isAdmin && order.customer_id !== req.user.id) throw httpError(404, 'Order not found');
    const cancellable = isAdmin
      ? ['placed', 'accepted', 'preparing', 'ready', 'picked_up']
      : ['placed', 'accepted'];
    if (!cancellable.includes(order.status)) {
      throw httpError(409, `An order that is "${order.status}" can no longer be cancelled`);
    }
    const r = db.prepare("UPDATE orders SET status = 'cancelled', updated_at = datetime('now') WHERE id = ? AND status = ?")
      .run(order.id, order.status);
    if (r.changes === 0) throw httpError(409, 'Order was just updated, please refresh');
    const updated = loadOrder(order.id);
    broadcast(updated);
    res.json(updated);
  }));

  // ---------- restaurant dashboard ----------
  app.get('/api/restaurant/mine', authenticate, requireRole('restaurant'), wrap((req, res) => {
    const r = myRestaurant(req.user.id);
    if (!r) throw httpError(404, 'No restaurant on this account');
    r.menu = db.prepare('SELECT id,name,description,price_cents,is_available FROM menu_items WHERE restaurant_id = ? ORDER BY id').all(r.id);
    res.json(r);
  }));

  app.patch('/api/restaurant/mine', authenticate, requireRole('restaurant'), wrap((req, res) => {
    const r = myRestaurant(req.user.id);
    const { is_open, description } = req.body || {};
    if (is_open !== undefined) db.prepare('UPDATE restaurants SET is_open = ? WHERE id = ?').run(is_open ? 1 : 0, r.id);
    if (typeof description === 'string') db.prepare('UPDATE restaurants SET description = ? WHERE id = ?').run(description, r.id);
    res.json(myRestaurant(req.user.id));
  }));

  app.post('/api/restaurant/menu', authenticate, requireRole('restaurant'), wrap((req, res) => {
    const r = myRestaurant(req.user.id);
    const { name, description = '', price } = req.body || {};
    const cents = Math.round(Number(price) * 100);
    if (!name || !name.trim()) throw httpError(400, 'Item name is required');
    if (!Number.isFinite(cents) || cents < 0) throw httpError(400, 'Enter a valid price');
    const id = Number(db.prepare('INSERT INTO menu_items (restaurant_id,name,description,price_cents) VALUES (?,?,?,?)')
      .run(r.id, name.trim(), description, cents).lastInsertRowid);
    res.status(201).json(db.prepare('SELECT * FROM menu_items WHERE id = ?').get(id));
  }));

  const ownedItem = (req) => {
    const r = myRestaurant(req.user.id);
    const item = db.prepare('SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ?').get(req.params.id, r.id);
    if (!item) throw httpError(404, 'Menu item not found');
    return item;
  };

  app.patch('/api/restaurant/menu/:id', authenticate, requireRole('restaurant'), wrap((req, res) => {
    const item = ownedItem(req);
    const { name, description, price, is_available } = req.body || {};
    const next = {
      name: name ?? item.name,
      description: description ?? item.description,
      price_cents: price !== undefined ? Math.round(Number(price) * 100) : item.price_cents,
      is_available: is_available !== undefined ? (is_available ? 1 : 0) : item.is_available,
    };
    if (!next.name.trim()) throw httpError(400, 'Item name is required');
    if (!Number.isFinite(next.price_cents) || next.price_cents < 0) throw httpError(400, 'Enter a valid price');
    db.prepare('UPDATE menu_items SET name=?, description=?, price_cents=?, is_available=? WHERE id=?')
      .run(next.name, next.description, next.price_cents, next.is_available, item.id);
    res.json(db.prepare('SELECT * FROM menu_items WHERE id = ?').get(item.id));
  }));

  app.delete('/api/restaurant/menu/:id', authenticate, requireRole('restaurant'), wrap((req, res) => {
    const item = ownedItem(req);
    // Past orders keep their own snapshot, so deleting is safe.
    db.prepare('DELETE FROM menu_items WHERE id = ?').run(item.id);
    res.status(204).end();
  }));

  app.get('/api/restaurant/orders', authenticate, requireRole('restaurant'), wrap((req, res) => {
    const r = myRestaurant(req.user.id);
    if (!r) throw httpError(404, 'No restaurant on this account');
    res.json(loadOrders('o.restaurant_id = ?', r.id));
  }));

  // ---------- rider ----------
  app.get('/api/rider/available', authenticate, requireRole('rider'), (_req, res) => {
    res.json(loadOrders("o.status = 'ready' AND o.rider_id IS NULL"));
  });

  app.get('/api/rider/mine', authenticate, requireRole('rider'), (req, res) => {
    res.json(loadOrders('o.rider_id = ?', req.user.id));
  });

  app.post('/api/rider/orders/:id/claim', authenticate, requireRole('rider'), wrap((req, res) => {
    // One atomic statement: only one rider can win a race for the same order.
    const r = db.prepare(`UPDATE orders SET rider_id = ?, status = 'picked_up', updated_at = datetime('now')
                          WHERE id = ? AND status = 'ready' AND rider_id IS NULL`)
      .run(req.user.id, req.params.id);
    if (r.changes === 0) throw httpError(409, 'This order is no longer available');
    const updated = loadOrder(req.params.id);
    broadcast(updated);
    res.json(updated);
  }));

  app.post('/api/rider/orders/:id/deliver', authenticate, requireRole('rider'), wrap((req, res) => {
    const r = db.prepare(`UPDATE orders SET status = 'delivered', updated_at = datetime('now')
                          WHERE id = ? AND rider_id = ? AND status = 'picked_up'`)
      .run(req.params.id, req.user.id);
    if (r.changes === 0) throw httpError(409, 'You cannot mark this order as delivered');
    const updated = loadOrder(req.params.id);
    broadcast(updated);
    res.json(updated);
  }));

  // ---------- admin ----------
  app.get('/api/admin/stats', authenticate, requireRole('admin'), (_req, res) => {
    const byStatus = db.prepare('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').all();
    const revenue = db.prepare("SELECT COALESCE(SUM(total_cents),0) AS cents FROM orders WHERE status = 'delivered'").get().cents;
    const users = db.prepare('SELECT role, COUNT(*) AS n FROM users GROUP BY role').all();
    const restaurants = db.prepare('SELECT COUNT(*) AS n FROM restaurants').get().n;
    const orders = db.prepare('SELECT COUNT(*) AS n FROM orders').get().n;
    res.json({ orders, revenue_cents: revenue, restaurants, byStatus, users });
  });

  app.get('/api/admin/users', authenticate, requireRole('admin'), (_req, res) => {
    res.json(db.prepare('SELECT id,name,email,role,created_at FROM users ORDER BY id').all());
  });

  app.get('/api/admin/orders', authenticate, requireRole('admin'), (_req, res) => {
    res.json(loadOrders('1 = 1'));
  });

  app.get('/api/admin/restaurants', authenticate, requireRole('admin'), (_req, res) => {
    res.json(db.prepare(`SELECT r.*, u.name AS owner_name FROM restaurants r JOIN users u ON u.id = r.owner_id ORDER BY r.id`).all());
  });

  app.patch('/api/admin/restaurants/:id', authenticate, requireRole('admin'), wrap((req, res) => {
    const r = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(req.params.id);
    if (!r) throw httpError(404, 'Restaurant not found');
    if (req.body?.is_active !== undefined) {
      db.prepare('UPDATE restaurants SET is_active = ? WHERE id = ?').run(req.body.is_active ? 1 : 0, r.id);
    }
    res.json(db.prepare('SELECT * FROM restaurants WHERE id = ?').get(r.id));
  }));

  // ---------- errors ----------
  app.use('/api', (_req, _res, next) => next(httpError(404, 'Not found')));
  app.use((err, _req, res, _next) => {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong' });
  });

  return app;
}

// Start the server only when run directly (so tests can import createApp).
// Compare real file paths, not URL strings, so this also works on Windows.
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const db = openDb();
    if (process.env.NODE_ENV !== 'production' && seedIfEmpty(db)) console.log('Seeded demo data');
  createApp(db).listen(PORT, () => console.log(`API listening on http://localhost:${PORT}`));
}