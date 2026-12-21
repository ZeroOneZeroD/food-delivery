import { useEffect, useState } from 'react';
import { api, getToken, setAuthFailHandler, setToken } from './api.js';
import { ToastProvider, useToast } from './components.jsx';
import Auth from './Auth.jsx';
import Customer from './Customer.jsx';
import Restaurant from './Restaurant.jsx';
import Rider from './Rider.jsx';
import Admin from './Admin.jsx';

const VIEWS = { customer: Customer, restaurant: Restaurant, rider: Rider, admin: Admin };
const ROLE_LABEL = { customer: 'Customer', restaurant: 'Restaurant', rider: 'Rider', admin: 'Admin' };

function Shell() {
  const notify = useToast();
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(Boolean(getToken()));

  const signOut = () => {
    setToken(null);
    setUser(null);
  };

  useEffect(() => {
    setAuthFailHandler(() => {
      signOut();
      notify('Your session ended. Sign in again to continue.', 'error');
    });
  }, [notify]);

  useEffect(() => {
    if (!getToken()) return;
    api('GET', '/auth/me')
      .then((d) => setUser(d.user))
      .catch(() => setToken(null))
      .finally(() => setChecking(false));
  }, []);

  if (checking) return null;
  if (!user) {
    return (
      <Auth
        onSignedIn={({ token, user: u }) => {
          setToken(token);
          setUser(u);
        }}
      />
    );
  }

  const View = VIEWS[user.role];
  return (
    <>
      <header className="topbar">
        <span className="brand">Chakula</span>
        <span className="topbar-user">
          <span>{user.name}</span>
          <span className="role-badge">{ROLE_LABEL[user.role]}</span>
          <button className="link" onClick={signOut}>Sign out</button>
        </span>
      </header>
      <main className="page">
        <View key={user.id} />
      </main>
    </>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}
