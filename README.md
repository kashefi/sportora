# Sportora

Sportora is a multi-tenant facility booking platform for gyms and sport facilities. Each facility gets its own branded booking page, sports, resources, prices, booking rules, customer data, and administration workspace.

## Product areas

- Public, tenant-branded booking experience
- Multi-hour consecutive reservations
- Configurable sports, resources, surfaces, capacity, duration, and price
- Facility administration: reservations, customers, availability, branding, settings
- Platform administration: create and manage client facilities
- Expo/React Native mobile application for iOS and Android
- SQLite persistence with tenant isolation

## Run locally

Requirements: Node.js 22 or newer.

```powershell
npm install
npm start
```

Open:

- Platform: http://localhost:3000
- Demo facility: http://localhost:3000/f/demo-gym
- Facility admin: http://localhost:3000/admin?facility=demo-gym
- Platform console: http://localhost:3000/platform

Demo facility credentials:

- Email: `admin@demo-gym.com`
- Password: `admin123`

Platform console password:

- `platform123`

For production, set `PLATFORM_PASSWORD` and `ADMIN_PASSWORD` environment variables. The facility admin password is created when a facility is provisioned.

## Configuration

Environment variables:

- `PORT`: HTTP port, defaults to `3000`
- `DB_PATH`: SQLite database path
- `PLATFORM_PASSWORD`: platform console password

The database is created automatically. Do not commit production database files.

## Mobile application

```powershell
cd mobile
npm install
npm start
```

Set `EXPO_PUBLIC_API_URL` to the running backend URL. Set `EXPO_PUBLIC_FACILITY_SLUG` to the facility slug.

## GitHub Pages demo

The `docs/` directory contains a static, self-contained test page for the booking experience. It does not require the Node server or database.

The published demo is available at:

https://kashefi.github.io/sportora/

The demo uses a hosted Supabase PostgreSQL database (`tzzbploibxcnkdkrxbxo`).
The public page can read and create demo reservations through Supabase's
anonymous API. The database schema is in `supabase/migrations/001_initial.sql`.

## API overview

- `GET /api/f/:slug/profile`
- `GET /api/f/:slug/sports`
- `GET /api/f/:slug/availability?date=YYYY-MM-DD&sportId=N`
- `POST /api/f/:slug/reservations`
- `POST /api/admin/:slug/login`
- `GET /api/admin/:slug/dashboard`
- `GET /api/admin/:slug/reservations`
- `GET /api/admin/:slug/resources`
- `POST /api/admin/:slug/resources`
- `PUT /api/admin/:slug/settings`
- `PUT /api/admin/:slug/branding`
- `POST /api/platform/facilities`

## Production notes

This repository is a working product prototype. Before a public commercial launch, move authentication to secure server-side sessions or OAuth, use managed PostgreSQL for horizontal scaling, add payment processing and email/SMS notifications, add automated backups, and deploy the Node service behind HTTPS.
