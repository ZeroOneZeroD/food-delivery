import { useEffect, useState } from 'react';
import { api, money, useLive } from './api.js';
import { Empty, Loading, OrderRow, Tabs, useAction } from './components.jsx';

const DELIVERY_FEE_CENTS = 15000;
const ACTIVE = ['placed', 'accepted', 'preparing', 'ready', 'picked_up'];

export default function Customer() {
  const [tab, setTab] = useState('order');
  const orders = useLive(() => api('GET', '/orders/mine'));
  const activeCount = (orders.data || []).filter((o) => ACTIVE.includes(o.status)).length;

  return (
    <>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[['order', 'Order food'], ['orders', 'My orders', activeCount]]}
      />
      {tab === 'order' ? (
        <Browse onPlaced={() => { orders.refresh(); setTab('orders'); }} />
      ) : (
        <MyOrders orders={orders} onBrowse={() => setTab('order')} />
      )}
    </>
  );
}

function Browse({ onPlaced }) {
  const [restaurants, setRestaurants] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    api('GET', '/restaurants').then(setRestaurants).catch((e) => setError(e.message));
  }, []);

  if (selected) return <Menu id={selected} onBack={() => setSelected(null)} onPlaced={onPlaced} />;
  if (!restaurants) return <Loading error={error} />;
  if (restaurants.length === 0) {
    return <Empty title="No restaurants are open for orders">Check back soon.</Empty>;
  }

  return (
    <section>
      <h2 className="page-title">Where are we eating?</h2>
      <ul className="rows">
        {restaurants.map((r) => (
          <li key={r.id}>
            <button className="row-button" disabled={!r.is_open} onClick={() => setSelected(r.id)}>
              <span className="row-main">
                <span className="row-title">{r.name}</span>
                <span className="muted">{r.cuisine}{r.description ? `. ${r.description}` : ''}</span>
              </span>
              <span className={r.is_open ? 'pill pill-open' : 'pill pill-closed'}>
                {r.is_open ? 'Open' : 'Closed'}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Menu({ id, onBack, onPlaced }) {
  const act = useAction();
  const [restaurant, setRestaurant] = useState(null);
  const [error, setError] = useState('');
  const [cart, setCart] = useState({});
  const [address, setAddress] = useState(() => localStorage.getItem('chakula_address') || '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('GET', `/restaurants/${id}`).then(setRestaurant).catch((e) => setError(e.message));
  }, [id]);

  if (!restaurant) return <Loading error={error} />;

  const change = (itemId, delta) =>
    setCart((c) => {
      const next = Math.max(0, Math.min(50, (c[itemId] || 0) + delta));
      const copy = { ...c };
      if (next === 0) delete copy[itemId]; else copy[itemId] = next;
      return copy;
    });

  const lines = restaurant.menu.filter((m) => cart[m.id]).map((m) => ({ ...m, qty: cart[m.id] }));
  const subtotal = lines.reduce((s, l) => s + l.price_cents * l.qty, 0);

  async function place() {
    setBusy(true);
    localStorage.setItem('chakula_address', address);
    const ok = await act(
      () => api('POST', '/orders', {
        restaurantId: restaurant.id,
        items: lines.map((l) => ({ menuItemId: l.id, quantity: l.qty })),
        deliveryAddress: address,
        note,
      }),
      'Order placed',
    );
    setBusy(false);
    if (ok) onPlaced();
  }

  return (
    <section className="split">
      <div>
        <button className="link" onClick={onBack}>All restaurants</button>
        <h2 className="page-title">{restaurant.name}</h2>
        <p className="muted">{restaurant.cuisine}</p>
        <ul className="rows">
          {restaurant.menu.map((m) => (
            <li key={m.id} className={`menu-row ${m.is_available ? '' : 'is-off'}`}>
              <span className="row-main">
                <span className="row-title">{m.name}</span>
                <span className="muted">{m.description}</span>
                <span className="price">{m.is_available ? money(m.price_cents) : 'Sold out today'}</span>
              </span>
              {m.is_available && (
                <span className="stepper">
                  <button aria-label={`Remove one ${m.name}`} onClick={() => change(m.id, -1)} disabled={!cart[m.id]}>−</button>
                  <output aria-label={`${m.name} quantity`}>{cart[m.id] || 0}</output>
                  <button aria-label={`Add one ${m.name}`} onClick={() => change(m.id, 1)}>+</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>

      <aside className="cart">
        <h3>Your order</h3>
        {lines.length === 0 ? (
          <p className="muted">Add something from the menu to start.</p>
        ) : (
          <>
            <ul className="order-items">
              {lines.map((l) => (
                <li key={l.id}><span>{l.qty} × {l.name}</span><span>{money(l.price_cents * l.qty)}</span></li>
              ))}
              <li className="order-fee"><span>Delivery</span><span>{money(DELIVERY_FEE_CENTS)}</span></li>
              <li className="order-total"><span>Total</span><span>{money(subtotal + DELIVERY_FEE_CENTS)}</span></li>
            </ul>
            <label>
              Delivery address
              <textarea rows={2} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Building, street, landmark" />
            </label>
            <label>
              Note for the restaurant
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" maxLength={300} />
            </label>
            <button className="btn btn-primary" disabled={busy || !address.trim()} onClick={place}>
              Place order
            </button>
            {!address.trim() && <p className="hint">Enter a delivery address to place your order.</p>}
          </>
        )}
      </aside>
    </section>
  );
}

function MyOrders({ orders, onBrowse }) {
  const act = useAction();
  if (!orders.data) return <Loading error={orders.error} />;
  if (orders.data.length === 0) {
    return (
      <Empty title="You have not ordered yet">
        <button className="link" onClick={onBrowse}>Browse restaurants</button>
      </Empty>
    );
  }
  const cancel = (id) => act(() => api('POST', `/orders/${id}/cancel`).then(orders.refresh), 'Order cancelled');

  return (
    <section>
      <h2 className="page-title">My orders</h2>
      {orders.data.map((o) => (
        <OrderRow key={o.id} order={o} showRider>
          {['placed', 'accepted'].includes(o.status) && (
            <button className="btn btn-danger" onClick={() => cancel(o.id)}>Cancel order</button>
          )}
        </OrderRow>
      ))}
    </section>
  );
}
