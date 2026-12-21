import { useState } from 'react';
import { api, money, useLive, when } from './api.js';
import { Empty, Loading, OrderRow, Tabs, useAction } from './components.jsx';

const OPEN_STATES = ['placed', 'accepted', 'preparing', 'ready', 'picked_up'];

export default function Admin() {
  const [tab, setTab] = useState('orders');
  const stats = useLive(() => api('GET', '/admin/stats'));
  const orders = useLive(() => api('GET', '/admin/orders'));
  const restaurants = useLive(() => api('GET', '/admin/restaurants'));
  const users = useLive(() => api('GET', '/admin/users'));
  const act = useAction();

  const count = (s) => stats.data?.byStatus.find((x) => x.status === s)?.n || 0;
  const inFlight = OPEN_STATES.reduce((n, s) => n + count(s), 0);

  const cancel = (id) =>
    act(() => api('POST', `/orders/${id}/cancel`).then(() => Promise.all([orders.refresh(), stats.refresh()])), 'Order cancelled');
  const setActive = (r) =>
    act(() => api('PATCH', `/admin/restaurants/${r.id}`, { is_active: !r.is_active }).then(restaurants.refresh),
      r.is_active ? `${r.name} suspended` : `${r.name} restored`);

  return (
    <>
      <h2 className="page-title">Operations</h2>
      {stats.data ? (
        <dl className="figures">
          <div><dt>Orders in progress</dt><dd>{inFlight}</dd></div>
          <div><dt>Delivered</dt><dd>{count('delivered')}</dd></div>
          <div><dt>Revenue from delivered orders</dt><dd>{money(stats.data.revenue_cents)}</dd></div>
          <div><dt>Restaurants</dt><dd>{stats.data.restaurants}</dd></div>
        </dl>
      ) : (
        <Loading error={stats.error} />
      )}

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[['orders', 'All orders', inFlight], ['restaurants', 'Restaurants'], ['users', 'People']]}
      />

      {tab === 'orders' && (
        !orders.data ? <Loading error={orders.error} /> :
        orders.data.length === 0 ? <Empty title="No orders yet" /> :
        orders.data.map((o) => (
          <OrderRow key={o.id} order={o} showCustomer showRider>
            {OPEN_STATES.includes(o.status) && (
              <button className="btn btn-danger" onClick={() => cancel(o.id)}>Cancel order</button>
            )}
          </OrderRow>
        ))
      )}

      {tab === 'restaurants' && (
        !restaurants.data ? <Loading error={restaurants.error} /> : (
          <ul className="rows">
            {restaurants.data.map((r) => (
              <li key={r.id} className={`menu-row ${r.is_active ? '' : 'is-off'}`}>
                <span className="row-main">
                  <span className="row-title">{r.name}</span>
                  <span className="muted">Owner: {r.owner_name}. {r.is_active ? (r.is_open ? 'Open for orders' : 'Closed by owner') : 'Suspended, hidden from customers'}</span>
                </span>
                <button className={r.is_active ? 'btn btn-danger-quiet' : 'btn btn-primary'} onClick={() => setActive(r)}>
                  {r.is_active ? 'Suspend' : 'Restore'}
                </button>
              </li>
            ))}
          </ul>
        )
      )}

      {tab === 'users' && (
        !users.data ? <Loading error={users.error} /> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Joined</th></tr></thead>
              <tbody>
                {users.data.map((u) => (
                  <tr key={u.id}><td>{u.name}</td><td>{u.email}</td><td>{u.role}</td><td>{when(u.created_at)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </>
  );
}
