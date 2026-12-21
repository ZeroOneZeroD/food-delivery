# Chakula: food delivery system

A working prototype of a four-sided food delivery platform: customers order, restaurants cook, riders deliver, and an admin oversees it all. Order status updates appear live on every screen.

- `docs/DESIGN.md`: architecture, data model, order state machine, API, roadmap
- `server/`: Node.js + Express API with SQLite (built-in `node:sqlite`, no native build step)
- `client/`: React + Vite front end, one app with a view per role

## Run it

Requires Node.js 22.5 or newer.

```bash
npm run install:all     # installs root, server and client dependencies
npm run dev             # API on :4000, web app on :5173
```

Open http://localhost:5173. The sign-in page has one-click demo buttons for each role. A demo database is created and seeded on first start (`server/data.db`).

| Role | Email | Password |
|---|---|---|
| Customer | customer@demo.com | demo123 |
| Restaurant (Mama Oliech) | mama@demo.com | demo123 |
| Restaurant (Pizza Luigi) | luigi@demo.com | demo123 |
| Rider | rider@demo.com | demo123 |
| Admin | admin@demo.com | admin123 |

Try it with several browser windows (or profiles) at once: place an order as the customer, accept and prepare it as the restaurant, pick it up and deliver it as the rider, and watch the customer's order move along the status rail without refreshing.

## Test

```bash
npm test
```

Runs the API test suite: the full order lifecycle, state-machine rules, ownership checks, validation, and admin actions.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | 4000 | API port |
| `JWT_SECRET` | `dev-secret-change-me` | Signing key for sessions. **Set this in any real deployment.** |
| `DB_PATH` | `data.db` | SQLite file location |

## Known prototype limits

No real payments, maps, or push notifications. Passwords are hashed with scrypt, but there is no rate limiting, email verification, or password reset. See the roadmap in `docs/DESIGN.md`.
