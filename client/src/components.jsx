import { createContext, useCallback, useContext, useState } from 'react';
import { money, when } from './api.js';

/* ---------- toasts ---------- */
const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const notify = useCallback((message, kind = 'ok') => {
    const id = Date.now() + Math.random();
    setToast({ id, message, kind });
    setTimeout(() => setToast((t) => (t && t.id === id ? null : t)), 4500);
  }, []);
  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {toast && <div className={`toast toast-${toast.kind}`}>{toast.message}</div>}
      </div>
    </ToastContext.Provider>
  );
}

/** Runs an async action, reports success or the server's error message. */
export function useAction() {
  const notify = useToast();
  return useCallback(
    async (fn, okMessage) => {
      try {
        const result = await fn();
        if (okMessage) notify(okMessage, 'ok');
        return result ?? true;
      } catch (e) {
        notify(e.message, 'error');
        return false;
      }
    },
    [notify],
  );
}

/* ---------- order status rail ---------- */
export const STATUS_LABEL = {
  placed: 'Order placed',
  accepted: 'Accepted',
  preparing: 'Being prepared',
  ready: 'Ready for pickup',
  picked_up: 'On the way',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  rejected: 'Rejected by restaurant',
};
const STEPS = ['placed', 'accepted', 'preparing', 'ready', 'picked_up', 'delivered'];
const STEP_SHORT = ['Placed', 'Accepted', 'Cooking', 'Ready', 'En route', 'Delivered'];

export function StatusRail({ status }) {
  if (status === 'cancelled' || status === 'rejected') {
    return <p className="rail-stopped">{STATUS_LABEL[status]}</p>;
  }
  const idx = STEPS.indexOf(status);
  const pct = (idx / (STEPS.length - 1)) * 100;
  return (
    <div className={`rail ${status === 'delivered' ? 'rail-done' : ''}`}>
      <p className="rail-now">{STATUS_LABEL[status]}</p>
      <div
        className="rail-track"
        role="img"
        aria-label={`Order status: ${STATUS_LABEL[status]}, step ${idx + 1} of ${STEPS.length}`}
      >
        <div className="rail-line" />
        <div className="rail-fill" style={{ width: `${pct}%` }} />
        {STEPS.map((s, i) => (
          <span
            key={s}
            className={`rail-stop ${i <= idx ? 'is-passed' : ''}`}
            style={{ left: `${(i / (STEPS.length - 1)) * 100}%` }}
          />
        ))}
        <span className="rail-marker" style={{ left: `${pct}%` }} />
      </div>
      <div className="rail-names" aria-hidden="true">
        {STEP_SHORT.map((n, i) => (
          <span
            key={n}
            className={i === idx ? 'is-now' : ''}
            style={{ left: `${(i / (STEPS.length - 1)) * 100}%` }}
          >
            {n}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ---------- order row ---------- */
export function OrderRow({ order, showCustomer, showRestaurant = true, showRider, children }) {
  return (
    <article className="order">
      <header className="order-head">
        <h3>Order {order.id}</h3>
        <span className="muted">{when(order.created_at)}</span>
      </header>
      <dl className="order-meta">
        {showRestaurant && (
          <div><dt>From</dt><dd>{order.restaurant_name}</dd></div>
        )}
        {showCustomer && (
          <div><dt>Customer</dt><dd>{order.customer_name}</dd></div>
        )}
        <div><dt>Deliver to</dt><dd>{order.delivery_address}</dd></div>
        {showRider && order.rider_name && (
          <div><dt>Rider</dt><dd>{order.rider_name}</dd></div>
        )}
      </dl>
      <ul className="order-items">
        {order.items.map((it, i) => (
          <li key={i}>
            <span>{it.quantity} × {it.name}</span>
            <span>{money(it.price_cents * it.quantity)}</span>
          </li>
        ))}
        <li className="order-fee">
          <span>Delivery</span>
          <span>{money(order.delivery_fee_cents)}</span>
        </li>
        <li className="order-total">
          <span>Total</span>
          <span>{money(order.total_cents)}</span>
        </li>
      </ul>
      {order.note && <p className="order-note">Note: {order.note}</p>}
      <StatusRail status={order.status} />
      {children && <div className="order-actions">{children}</div>}
    </article>
  );
}

/* ---------- small pieces ---------- */
export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(([id, label, count]) => (
        <button
          key={id}
          role="tab"
          aria-selected={value === id}
          className={value === id ? 'tab is-active' : 'tab'}
          onClick={() => onChange(id)}
        >
          {label}
          {count > 0 && <span className="tab-count">{count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Empty({ title, children }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children && <p className="muted">{children}</p>}
    </div>
  );
}

export function Loading({ error }) {
  return error ? (
    <p className="form-error">{error}</p>
  ) : (
    <p className="muted">Loading...</p>
  );
}
