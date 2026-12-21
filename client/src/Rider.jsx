import { useState } from 'react';
import { api, useLive } from './api.js';
import { Empty, Loading, OrderRow, Tabs, useAction } from './components.jsx';

export default function Rider() {
  const [tab, setTab] = useState('available');
  const available = useLive(() => api('GET', '/rider/available'));
  const mine = useLive(() => api('GET', '/rider/mine'));
  const act = useAction();

  if (!available.data || !mine.data) return <Loading error={available.error || mine.error} />;

  const current = mine.data.filter((o) => o.status === 'picked_up');
  const done = mine.data.filter((o) => o.status !== 'picked_up');

  const refreshAll = () => Promise.all([available.refresh(), mine.refresh()]);
  const claim = async (id) => {
    const ok = await act(() => api('POST', `/rider/orders/${id}/claim`).then(refreshAll), 'Pickup confirmed. Head to the restaurant.');
    if (ok) setTab('mine');
    else refreshAll();
  };
  const deliver = (id) => act(() => api('POST', `/rider/orders/${id}/deliver`).then(refreshAll), 'Delivery completed');

  return (
    <>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[['available', 'Ready for pickup', available.data.length], ['mine', 'My deliveries', current.length]]}
      />
      {tab === 'available' ? (
        available.data.length === 0 ? (
          <Empty title="No orders are ready right now">This list updates on its own when a kitchen finishes an order.</Empty>
        ) : (
          <section>
            {available.data.map((o) => (
              <OrderRow key={o.id} order={o}>
                <button className="btn btn-primary" onClick={() => claim(o.id)}>Pick up this order</button>
              </OrderRow>
            ))}
          </section>
        )
      ) : (
        <section>
          {current.length === 0 && done.length === 0 && (
            <Empty title="You have no deliveries yet">Pick up a ready order to get started.</Empty>
          )}
          {current.map((o) => (
            <OrderRow key={o.id} order={o} showCustomer>
              <button className="btn btn-primary" onClick={() => deliver(o.id)}>Mark as delivered</button>
            </OrderRow>
          ))}
          {done.length > 0 && <h3 className="group-title">Past deliveries</h3>}
          {done.map((o) => <OrderRow key={o.id} order={o} showCustomer />)}
        </section>
      )}
    </>
  );
}
