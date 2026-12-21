import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedIfEmpty } from '../db.js';
import { createApp } from '../index.js';

const db = openDb(':memory:');
seedIfEmpty(db);
const server = createApp(db).listen(0);
const base = `http://localhost:${server.address().port}/api`;
test.after(() => server.close());

async function call(method, path, token, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
async function login(email, password = 'demo123') {
  const r = await call('POST', '/auth/login', null, { email, password });
  assert.equal(r.status, 200, `login ${email}`);
  return r.body.token;
}

test('full order lifecycle: place -> accept -> prepare -> ready -> claim -> deliver', async () => {
  const customer = await login('customer@demo.com');
  const mama = await login('mama@demo.com');
  const rider = await login('rider@demo.com');
  const admin = await login('admin@demo.com', 'admin123');

  const list = await call('GET', '/restaurants', customer);
  assert.equal(list.body.length, 2);
  const rest = await call('GET', `/restaurants/${list.body[0].id}`, customer);
  const [a, b] = rest.body.menu;

  const placed = await call('POST', '/orders', customer, {
    restaurantId: rest.body.id,
    items: [{ menuItemId: a.id, quantity: 2 }, { menuItemId: b.id, quantity: 1 }],
    deliveryAddress: '12 Kimathi St, Nairobi',
  });
  assert.equal(placed.status, 201);
  assert.equal(placed.body.status, 'placed');
  const expectedSubtotal = a.price_cents * 2 + b.price_cents;
  assert.equal(placed.body.subtotal_cents, expectedSubtotal);
  assert.equal(placed.body.total_cents, expectedSubtotal + 15000);
  const id = placed.body.id;

  // Rider cannot see or claim it yet
  assert.equal((await call('GET', '/rider/available', rider)).body.length, 0);
  assert.equal((await call('POST', `/rider/orders/${id}/claim`, rider)).status, 409);

  // Restaurant cannot skip steps
  assert.equal((await call('POST', `/orders/${id}/status`, mama, { status: 'ready' })).status, 409);

  for (const s of ['accepted', 'preparing', 'ready']) {
    const r = await call('POST', `/orders/${id}/status`, mama, { status: s });
    assert.equal(r.status, 200);
    assert.equal(r.body.status, s);
  }

  // Customer can no longer cancel once it is being prepared
  assert.equal((await call('POST', `/orders/${id}/cancel`, customer)).status, 409);

  assert.equal((await call('GET', '/rider/available', rider)).body.length, 1);
  const claimed = await call('POST', `/rider/orders/${id}/claim`, rider);
  assert.equal(claimed.status, 200);
  assert.equal(claimed.body.status, 'picked_up');
  assert.equal(claimed.body.rider_name, 'Rider Joe');

  // A second claim loses the race
  assert.equal((await call('POST', `/rider/orders/${id}/claim`, rider)).status, 409);

  const delivered = await call('POST', `/rider/orders/${id}/deliver`, rider);
  assert.equal(delivered.body.status, 'delivered');

  const mine = await call('GET', '/orders/mine', customer);
  assert.equal(mine.body[0].status, 'delivered');

  const stats = await call('GET', '/admin/stats', admin);
  assert.equal(stats.body.revenue_cents, expectedSubtotal + 15000);
});

test('security and validation rules', async () => {
  const customer = await login('customer@demo.com');
  const mama = await login('mama@demo.com');
  const luigi = await login('luigi@demo.com');

  // No token / wrong role
  assert.equal((await call('GET', '/restaurants')).status, 401);
  assert.equal((await call('GET', '/admin/stats', customer)).status, 403);
  assert.equal((await call('GET', '/rider/available', customer)).status, 403);

  const rests = (await call('GET', '/restaurants', customer)).body;
  const mamaRest = rests.find((r) => r.name.includes('Oliech'));
  const luigiRest = rests.find((r) => r.name.includes('Luigi'));
  const mamaMenu = (await call('GET', `/restaurants/${mamaRest.id}`, customer)).body.menu;
  const luigiMenu = (await call('GET', `/restaurants/${luigiRest.id}`, customer)).body.menu;

  // Cart item from a different restaurant is rejected
  const mixed = await call('POST', '/orders', customer, {
    restaurantId: mamaRest.id,
    items: [{ menuItemId: luigiMenu[0].id, quantity: 1 }],
    deliveryAddress: 'Somewhere',
  });
  assert.equal(mixed.status, 400);

  // Empty cart, bad quantity, missing address
  assert.equal((await call('POST', '/orders', customer, { restaurantId: mamaRest.id, items: [], deliveryAddress: 'x' })).status, 400);
  assert.equal((await call('POST', '/orders', customer, { restaurantId: mamaRest.id, items: [{ menuItemId: mamaMenu[0].id, quantity: 0 }], deliveryAddress: 'x' })).status, 400);
  assert.equal((await call('POST', '/orders', customer, { restaurantId: mamaRest.id, items: [{ menuItemId: mamaMenu[0].id, quantity: 1 }] })).status, 400);

  // Another restaurant owner cannot touch this order
  const order = (await call('POST', '/orders', customer, {
    restaurantId: mamaRest.id, items: [{ menuItemId: mamaMenu[0].id, quantity: 1 }], deliveryAddress: 'x',
  })).body;
  assert.equal((await call('POST', `/orders/${order.id}/status`, luigi, { status: 'accepted' })).status, 404);

  // Owner cannot edit another restaurant's menu
  assert.equal((await call('PATCH', `/restaurant/menu/${luigiMenu[0].id}`, mama, { price: 1 })).status, 404);

  // Unavailable item and closed restaurant block ordering
  await call('PATCH', `/restaurant/menu/${mamaMenu[1].id}`, mama, { is_available: false });
  assert.equal((await call('POST', '/orders', customer, { restaurantId: mamaRest.id, items: [{ menuItemId: mamaMenu[1].id, quantity: 1 }], deliveryAddress: 'x' })).status, 409);
  await call('PATCH', '/restaurant/mine', mama, { is_open: false });
  assert.equal((await call('POST', '/orders', customer, { restaurantId: mamaRest.id, items: [{ menuItemId: mamaMenu[0].id, quantity: 1 }], deliveryAddress: 'x' })).status, 409);
  await call('PATCH', '/restaurant/mine', mama, { is_open: true });

  // Customer can cancel while still "placed"
  const cancelled = await call('POST', `/orders/${order.id}/cancel`, customer);
  assert.equal(cancelled.body.status, 'cancelled');

  // Registration: duplicate email, short password, cannot self-register as admin
  assert.equal((await call('POST', '/auth/register', null, { name: 'X', email: 'customer@demo.com', password: 'secret1' })).status, 409);
  assert.equal((await call('POST', '/auth/register', null, { name: 'X', email: 'n@x.com', password: '123' })).status, 400);
  assert.equal((await call('POST', '/auth/register', null, { name: 'X', email: 'n@x.com', password: 'secret1', role: 'admin' })).status, 400);
  assert.equal((await call('POST', '/auth/register', null, { name: 'New Rider', email: 'n@x.com', password: 'secret1', role: 'rider' })).status, 201);
});

test('admin can suspend a restaurant and cancel an in-flight order', async () => {
  const customer = await login('customer@demo.com');
  const admin = await login('admin@demo.com', 'admin123');
  const luigi = await login('luigi@demo.com');
  const rests = (await call('GET', '/restaurants', customer)).body;
  const luigiRest = rests.find((r) => r.name.includes('Luigi'));
  const menu = (await call('GET', `/restaurants/${luigiRest.id}`, customer)).body.menu;

  const order = (await call('POST', '/orders', customer, {
    restaurantId: luigiRest.id, items: [{ menuItemId: menu[0].id, quantity: 1 }], deliveryAddress: 'x',
  })).body;
  await call('POST', `/orders/${order.id}/status`, luigi, { status: 'accepted' });
  await call('POST', `/orders/${order.id}/status`, luigi, { status: 'preparing' });
  assert.equal((await call('POST', `/orders/${order.id}/cancel`, admin)).body.status, 'cancelled');

  await call('PATCH', `/admin/restaurants/${luigiRest.id}`, admin, { is_active: false });
  const after = (await call('GET', '/restaurants', customer)).body;
  assert.ok(!after.some((r) => r.id === luigiRest.id));
});
