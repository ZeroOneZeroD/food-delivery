import { useState } from 'react';
import { api } from './api.js';

const DEMOS = [
  ['Customer', 'customer@demo.com', 'demo123'],
  ['Restaurant', 'mama@demo.com', 'demo123'],
  ['Rider', 'rider@demo.com', 'demo123'],
  ['Admin', 'admin@demo.com', 'admin123'],
];

export default function Auth({ onSignedIn }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'customer', restaurantName: '', cuisine: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e, override) {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = override || (mode === 'login' ? { email: form.email, password: form.password } : form);
      const data = await api('POST', mode === 'login' || override ? '/auth/login' : '/auth/register', body);
      onSignedIn(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <section className="auth-pitch">
        <h1>Chakula</h1>
        <p className="auth-lede">Hot food from the kitchen to the door, with every step visible.</p>
        <div className="auth-demo">
          <p className="muted">Try the demo as</p>
          <div className="auth-demo-row">
            {DEMOS.map(([label, email, password]) => (
              <button key={email} className="btn btn-quiet" disabled={busy} onClick={() => submit(null, { email, password })}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <form className="auth-form" onSubmit={submit}>
        <h2>{mode === 'login' ? 'Sign in' : 'Create your account'}</h2>

        {mode === 'register' && (
          <>
            <label>
              Your name
              <input value={form.name} onChange={set('name')} required autoComplete="name" />
            </label>
            <label>
              I am a
              <select value={form.role} onChange={set('role')}>
                <option value="customer">Customer, I want to order food</option>
                <option value="restaurant">Restaurant owner</option>
                <option value="rider">Rider</option>
              </select>
            </label>
            {form.role === 'restaurant' && (
              <>
                <label>
                  Restaurant name
                  <input value={form.restaurantName} onChange={set('restaurantName')} required />
                </label>
                <label>
                  Cuisine
                  <input value={form.cuisine} onChange={set('cuisine')} placeholder="Kenyan, Italian, Indian" />
                </label>
              </>
            )}
          </>
        )}

        <label>
          Email
          <input type="email" value={form.email} onChange={set('email')} required autoComplete="email" />
        </label>
        <label>
          Password
          <input
            type="password"
            value={form.password}
            onChange={set('password')}
            required
            minLength={mode === 'register' ? 6 : undefined}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          />
          {mode === 'register' && <span className="hint">At least 6 characters</span>}
        </label>

        {error && <p className="form-error" role="alert">{error}</p>}

        <button className="btn btn-primary" disabled={busy}>
          {mode === 'login' ? 'Sign in' : 'Create account'}
        </button>
        <button
          type="button"
          className="link"
          onClick={() => {
            setMode(mode === 'login' ? 'register' : 'login');
            setError('');
          }}
        >
          {mode === 'login' ? 'New here? Create an account' : 'Already have an account? Sign in'}
        </button>
      </form>
    </main>
  );
}
