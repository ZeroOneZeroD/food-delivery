import { useState } from 'react';
import { api, money, useLive } from './api.js';
import { Empty, Loading, OrderRow, Tabs, useAction } from './components.jsx';

const NEXT = {
  accepted: ['preparing', 'Start preparing'],
  preparing: ['ready', 'Mark ready for pickup'],
};

export default function Restaurant() {
  const [tab, setTab] = useState('orders');
  const orders = useLive(() => api('GET', '/restaurant/orders'));
  const shop = useLive(() => api('GET', '/restaurant/mine'));
  const act = useAction();
  const waiting = (orders.data || []).filter((o) => o.status === 'placed').length;

  if (!shop.data) return <Loading error={shop.error} />;

  const toggleOpen = () =>
    act(() => api('PATCH', '/restaurant/mine', { is_open: !shop.data.is_open }).then(shop.refresh),
      shop.data.is_open ? 'You are closed for orders' : 'You are open for orders');

  return (
    <>
      <div className="shop-head">
        <div>
          <h2 className="page-title">{shop.data.name}</h2>
          <p className="muted">{shop.data.is_open ? 'Customers can order now.' : 'Customers cannot order right now.'}</p>
        </div>
        <button className={shop.data.is_open ? 'btn btn-quiet' : 'btn btn-primary'} onClick={toggleOpen}>
          {shop.data.is_open ? 'Close for orders' : 'Open for orders'}
        </button>
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[['orders', 'Orders', waiting], ['menu', 'Menu']]} />
      {tab === 'orders' ? <Orders orders={orders} /> : <MenuEditor shop={shop} />}
    </>
  );
}

function Orders({ orders }) {
  const act = useAction();
  if (!orders.data) return <Loading error={orders.error} />;
  const move = (id, status, msg) =>
    act(() => api('POST', `/orders/${id}/status`, { status }).then(orders.refresh), msg);

  const groups = [
    ['Needs your answer', (o) => o.status === 'placed'],
    ['In the kitchen', (o) => ['accepted', 'preparing'].includes(o.status)],
    ['Waiting for a rider', (o) => o.status === 'ready'],
    ['Out for delivery', (o) => o.status === 'picked_up'],
    ['Finished', (o) => ['delivered', 'cancelled', 'rejected'].includes(o.status)],
  ];
  if (orders.data.length === 0) {
    return <Empty title="No orders yet">New orders appear here the moment a customer places one.</Empty>;
  }

  return (
    <section>
      {groups.map(([title, test]) => {
        const list = orders.data.filter(test);
        if (list.length === 0) return null;
        return (
          <div key={title} className="group">
            <h3 className="group-title">{title}</h3>
            {list.map((o) => (
              <OrderRow key={o.id} order={o} showCustomer showRestaurant={false} showRider>
                {o.status === 'placed' && (
                  <>
                    <button className="btn btn-primary" onClick={() => move(o.id, 'accepted', 'Order accepted')}>Accept order</button>
                    <button className="btn btn-danger" onClick={() => move(o.id, 'rejected', 'Order rejected')}>Reject order</button>
                  </>
                )}
                {NEXT[o.status] && (
                  <button className="btn btn-primary" onClick={() => move(o.id, NEXT[o.status][0], NEXT[o.status][1] === 'Start preparing' ? 'Preparing started' : 'Marked ready')}>
                    {NEXT[o.status][1]}
                  </button>
                )}
              </OrderRow>
            ))}
          </div>
        );
      })}
    </section>
  );
}

function MenuEditor({ shop }) {
  const act = useAction();
  const [draft, setDraft] = useState({ name: '', description: '', price: '' });
  const [editing, setEditing] = useState(null); // { id, name, description, price }

  const add = async (e) => {
    e.preventDefault();
    const ok = await act(() => api('POST', '/restaurant/menu', draft).then(shop.refresh), 'Item added to menu');
    if (ok) setDraft({ name: '', description: '', price: '' });
  };
  const saveEdit = async () => {
    const ok = await act(() => api('PATCH', `/restaurant/menu/${editing.id}`, editing).then(shop.refresh), 'Item saved');
    if (ok) setEditing(null);
  };
  const toggle = (m) =>
    act(() => api('PATCH', `/restaurant/menu/${m.id}`, { is_available: !m.is_available }).then(shop.refresh),
      m.is_available ? `${m.name} marked sold out` : `${m.name} is available again`);
  const remove = (m) => {
    if (!window.confirm(`Delete ${m.name} from your menu? Past orders keep their record.`)) return;
    act(() => api('DELETE', `/restaurant/menu/${m.id}`).then(shop.refresh), 'Item deleted');
  };

  return (
    <section>
      <ul className="rows">
        {shop.data.menu.map((m) => (
          <li key={m.id} className={`menu-row ${m.is_available ? '' : 'is-off'}`}>
            {editing?.id === m.id ? (
              <div className="inline-edit">
                <input aria-label="Item name" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                <input aria-label="Description" value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
                <input aria-label="Price in KES" type="number" min="0" step="1" value={editing.price} onChange={(e) => setEditing({ ...editing, price: e.target.value })} />
                <span className="btn-group">
                  <button className="btn btn-primary" onClick={saveEdit}>Save item</button>
                  <button className="btn btn-quiet" onClick={() => setEditing(null)}>Cancel</button>
                </span>
              </div>
            ) : (
              <>
                <span className="row-main">
                  <span className="row-title">{m.name}</span>
                  <span className="muted">{m.description}</span>
                  <span className="price">{money(m.price_cents)}{m.is_available ? '' : '. Sold out'}</span>
                </span>
                <span className="btn-group">
                  <button className="btn btn-quiet" onClick={() => toggle(m)}>{m.is_available ? 'Mark sold out' : 'Mark available'}</button>
                  <button className="btn btn-quiet" onClick={() => setEditing({ id: m.id, name: m.name, description: m.description, price: m.price_cents / 100 })}>Edit</button>
                  <button className="btn btn-danger-quiet" onClick={() => remove(m)}>Delete</button>
                </span>
              </>
            )}
          </li>
        ))}
        {shop.data.menu.length === 0 && <Empty title="Your menu is empty">Add your first dish below.</Empty>}
      </ul>

      <form className="add-item" onSubmit={add}>
        <h3>Add a dish</h3>
        <label>Name<input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required /></label>
        <label>Description<input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
        <label>Price in KES<input type="number" min="0" step="1" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} required /></label>
        <button className="btn btn-primary">Add to menu</button>
      </form>
    </section>
  );
}
