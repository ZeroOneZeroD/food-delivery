# Food Delivery System: Design

## 1. Goals

A multi-sided platform connecting **customers**, **restaurants**, and **riders**, operated by an **admin**.

| Role | Core jobs |
|---|---|
| Customer | Browse restaurants and menus, build a cart, place an order, track it live |
| Restaurant | Manage menu and availability, accept or reject orders, mark food ready |
| Rider | See available deliveries, claim one, update pickup and delivery status |
| Admin | Manage users and restaurants, monitor all orders, view revenue and stats |

Out of scope for the prototype: real payment processing, maps and routing, push notifications, ratings.

## 2. Architecture

```
React SPA (customer / restaurant / rider / admin views)
        |  REST (JSON) + Server-Sent Events
Express API  --  auth (JWT) + role guard
        |
SQLite (Node's built-in node:sqlite, Node 22.5+)
```

- **REST** for all commands and queries.
- **Server-Sent Events** (`/api/events`) push order status changes so every screen updates live without polling.
- **JWT** bearer tokens carry the user id and role. A role guard middleware protects every route.
- **SQLite** keeps the prototype zero-setup. The data layer is plain SQL, so moving to PostgreSQL later is a mechanical change.

### Production path
API behind a load balancer, PostgreSQL, Redis pub/sub for event fan-out across instances, a payment provider (for Kenya: M-Pesa Daraja or Stripe), a maps provider for ETAs, and push notifications for riders.

## 3. Data model

- **users**: id, name, email, password_hash, role (`customer|restaurant|rider|admin`), created_at
- **restaurants**: id, owner_id, name, cuisine, description, is_open (set by the owner), is_active (set by the admin; suspended restaurants are hidden from customers)
- **menu_items**: id, restaurant_id, name, description, price_cents, is_available
- **orders**: id, customer_id, restaurant_id, rider_id (nullable), status, subtotal_cents, delivery_fee_cents (flat 150 KES in the prototype), total_cents, delivery_address, note, created_at, updated_at
- **order_items**: id, order_id, menu_item_id, name, price_cents, quantity (name and price are snapshotted at order time)

Money is stored as integer cents to avoid floating-point errors.

## 4. Order state machine

```
placed --> accepted --> preparing --> ready --> picked_up --> delivered
   |          
   +--> rejected            (any pre-pickup state) --> cancelled
```

| Transition | Allowed actor |
|---|---|
| placed -> accepted / rejected | Restaurant owner |
| accepted -> preparing -> ready | Restaurant owner |
| ready -> picked_up (rider claims) | Rider |
| picked_up -> delivered | The assigned rider |
| placed/accepted -> cancelled | Customer (their own orders only) |
| any in-progress state -> cancelled | Admin |

The server enforces this table. The client never decides what is legal.

## 5. API

Auth
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`

Customer
- `GET /api/restaurants`, `GET /api/restaurants/:id`
- `POST /api/orders`, `GET /api/orders/mine`, `POST /api/orders/:id/cancel`

Restaurant
- `GET /api/restaurant/mine`, `PATCH /api/restaurant/mine` (open or close the restaurant)
- `POST /api/restaurant/menu`, `PATCH /api/restaurant/menu/:id`, `DELETE /api/restaurant/menu/:id`
- `GET /api/restaurant/orders`, `POST /api/orders/:id/status`

Rider
- `GET /api/rider/available`, `GET /api/rider/mine`, `POST /api/rider/orders/:id/claim`, `POST /api/rider/orders/:id/deliver`

Admin
- `GET /api/admin/stats`, `GET /api/admin/users`, `GET /api/admin/orders`
- `GET /api/admin/restaurants`, `PATCH /api/admin/restaurants/:id` (suspend or restore)
- `POST /api/orders/:id/cancel` also accepts the admin role

Live
- `GET /api/events?token=...` (SSE)

## 6. Key decisions and trade-offs

- **Single React app with role-based views** keeps the prototype small. In production the rider app would likely be a separate mobile app.
- **Claim-based rider assignment** (first rider to claim a ready order wins, enforced by an atomic SQL update) is simpler and fairer than a dispatch algorithm. Auto-dispatch by distance is the natural next step.
- **Price snapshots on order items** mean later menu edits never change past orders.
- **Server-side totals**: the server recalculates prices from the database, so a tampered client cannot change what it pays.

## 7. Roadmap

1. Payments (M-Pesa or card) with an `awaiting_payment` state
2. Geolocation, delivery fees by distance, rider live location on a map
3. Ratings and reviews, promo codes
4. Auto-dispatch and batching
5. Push notifications, PostgreSQL, Redis, containerized deployment
