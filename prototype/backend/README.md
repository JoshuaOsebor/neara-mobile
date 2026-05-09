# Neara Backend

Standalone backend for the Neara mobile app.

## Runtime

- Node.js
- PostgreSQL

## Environment

Create `.env` in this folder using `.env.example`.

Required variables:

- `DATABASE_URL`
- `NODE_ENV`
- `PORT`
- `HOST`
- `JWT_SECRET`
- `PAYMENT_PROVIDER`
- `PAYSTACK_SECRET_KEY`
- `PRO_SUBSCRIPTION_AMOUNT_KOBO`
- `PRO_SUBSCRIPTION_CURRENCY`
- `STORE_SUBSCRIPTION_AMOUNT_KOBO`
- `STORE_SUBSCRIPTION_CURRENCY`
- `CORS_ALLOWED_ORIGINS`
- `TRUST_PROXY`

Optional variables:

- `DB_POOL_MAX` default `10`
- `DATABASE_SSL_MODE` default `prefer` in development, `require` in production
- `PAYMENT_SUCCESS_URL` default `https://example.com/payments/success`
- `PAYMENT_CANCEL_URL` default `https://example.com/payments/cancel`
- `PAYMENT_WEBHOOK_SECRET` default empty

Neon checklist:

- Set `DATABASE_URL` to your Neon pooled connection string (`sslmode=require`).
- Keep `DATABASE_SSL_MODE=require` for production runtimes.
- Set `NODE_ENV=production` in deployed environments.
- Set strict browser origins in `CORS_ALLOWED_ORIGINS` (no wildcard).
- Set `TRUST_PROXY=true` when running behind a platform proxy/load balancer.

## Start

```bash
npm install
npm run dev
```

## Render Deployment

A `render.yaml` at the repository root defines the web service. Before deploying:

1. Connect the GitHub repo in the Render dashboard.
2. Render will detect `render.yaml` automatically.
3. Set the following environment variables as **secret** in the Render service settings:

| Variable                         | Notes                                              |
| -------------------------------- | -------------------------------------------------- |
| `DATABASE_URL`                   | Neon pooled URL — `sslmode=require`                |
| `JWT_SECRET`                     | Min 32 random chars                                |
| `PAYSTACK_SECRET_KEY`            | `sk_live_…` — backend only, never expose to client |
| `CORS_ALLOWED_ORIGINS`           | Comma-separated HTTPS origins of your app clients  |
| `PAYMENT_PROVIDER`               | `paystack`                                         |
| `PRO_SUBSCRIPTION_AMOUNT_KOBO`   | e.g. `100000`                                      |
| `STORE_SUBSCRIPTION_AMOUNT_KOBO` | e.g. `100000`                                      |
| `PRO_SUBSCRIPTION_CURRENCY`      | `NGN`                                              |
| `STORE_SUBSCRIPTION_CURRENCY`    | `NGN`                                              |
| `PAYMENT_SUCCESS_URL`            | Redirect/deeplink after payment                    |
| `PAYMENT_CANCEL_URL`             | Redirect/deeplink on cancel                        |
| `EXPO_ACCESS_TOKEN`              | Required for push notifications                    |

Already set by `render.yaml` (do not override unless intentional):

| Variable      | Value        |
| ------------- | ------------ |
| `NODE_ENV`    | `production` |
| `TRUST_PROXY` | `true`       |

The following are resolved automatically by Render and do not need to be set:

| Variable | Notes                         |
| -------- | ----------------------------- |
| `PORT`   | Injected by Render at runtime |

Build command: `npm install`  
Start command: `node server.js`  
Health check path: `/health`

## Database

This backend currently bootstraps its schema at startup via [`config/ensureSchema.js`](./config/ensureSchema.js).

Tables currently managed there:

- `users`
- `stores`
- `products`
- `product_variants`
- `saved_stores`
- `conversations`
- `messages`

## Seeds

```bash
npm run seed
npm run seed:search
```

`npm run seed` now uses [`seed.js`](./seed.js) to populate:

- `users` with dummy store owners
- `stores` with 5 Nigerian sample stores
- `products` with 50 realistic grocery and deli items
- `product_variants` with 100 purchasable variants and stock quantities

The script is idempotent by business key:

- users by lowercase email
- stores by lowercase store name
- products by store plus lowercase product name
- variants by product plus lowercase variant name

From the repo root, you can also run:

```bash
npm run seed
```

## Standalone Notes

- This backend no longer needs runtime imports from the old LocalStore frontend.
- The app should point to this backend through the shared frontend API contract in `services/api.ts`:
  - Web: `EXPO_PUBLIC_API_URL_DEV_WEB`
  - Native: `EXPO_PUBLIC_API_URL_DEV_MOBILE`
- For a production-grade standalone system, SQL migrations should eventually replace runtime schema bootstrapping.

## CORS and Connectivity Contract

Development CORS allows:

- configured origins from backend env (`CORS_ALLOWED_ORIGINS`)
- localhost web origins (`http://localhost:3000`, `3001`, `8081`, `8082`, `8083`)
- LAN origins when not in production

Production CORS allows only explicitly configured origins.
Production startup fails if `CORS_ALLOWED_ORIGINS` is empty, contains wildcard entries, or contains invalid origins.

Frontend API base selection should align with this:

- Web dev: use localhost or configured dev API origin.
- Native dev: use configured dev API origin first; Expo/LAN fallback is allowed.
- Production app: use only stable public API origins (never localhost/LAN).
