# Sweet Computers and Communications — e-commerce platform

Premium Nigerian technology store (NGN, English). React SPA + Express REST API + MySQL 8 via Prisma,
built to run on **HorganHost cPanel shared hosting** (Setup Node.js App / Passenger) — no Docker,
Redis, PM2, root access or background daemons required.

> **Status: Phases 1–3, 5 and 6 of 7 built** (Phase 4 — payments & orders — skipped for now). See [docs/PHASE_REPORT.md](docs/PHASE_REPORT.md)
> for exactly what works, what was tested, and what is next. Deployment: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Stack

| Layer | Tech |
|---|---|
| Client (`/client`) | React 19, TypeScript, Vite, Tailwind CSS v4, shadcn-style UI (Radix), Lucide, Framer Motion, React Hook Form, Zod, TanStack Query, React Router 7 |
| API (`/server`) | Node.js 20+ LTS, Express 5, TypeScript, Zod, cookie sessions stored in MySQL, bcrypt, Helmet, Nodemailer — bundled to one CommonJS file with tsup |
| Database (`/prisma`) | MySQL 8 via Prisma ORM (`provider = "mysql"`), Decimal money columns |
| Shared (`/shared`) | Zod schemas, permission catalogue, settings keys, category taxonomy — used by both client and API |
| Tests | Vitest (unit + MySQL integration via Supertest), Playwright (desktop + mobile e2e) |

## Project layout

```
app.js                 cPanel/Passenger startup file → server/dist/index.js
client/                React SPA (src/routes, src/components/{ui,layout,shared}, src/hooks, src/lib)
server/                Express API (src/{config,auth,middleware,routes,services,lib}, tests/)
shared/                Code shared by client and server
prisma/                schema.prisma, migrations/, seed-base.ts, seed-dev.ts, create-admin.ts
e2e/                   Playwright specs + production-build test server
docs/                  DEPLOYMENT.md, PHASE_REPORT.md
```

## Local development

Requirements: Node.js 20.11+ and a MySQL 8 server (local install, XAMPP/MAMP's MySQL 8, or Docker).

```bash
npm install
cp .env.example .env            # then edit DATABASE_URL, SESSION_SECRET, DEV_SEED_PASSWORD, TEST_DATABASE_URL
npx prisma migrate dev          # creates tables in your DEV database
npm run seed:base               # roles, permissions, category taxonomy, empty settings (safe, idempotent)
npm run seed:dev                # DEVELOPMENT ONLY: @dev.sweet.test accounts + a [SAMPLE] product catalog
npm run dev                     # API on :4000, web on http://localhost:5173 (Vite proxies /api)
```

Optional local MySQL in Docker (development convenience only — production does not use Docker):

```bash
docker run -d --name sweet-mysql -e MYSQL_ROOT_PASSWORD=devroot -e MYSQL_DATABASE=sweet_dev -p 3307:3306 mysql:8.0
docker exec sweet-mysql mysql -uroot -pdevroot -e "CREATE DATABASE sweet_test"
```

### Staff accounts

- **Development:** `npm run seed:dev` creates `super.admin@dev.sweet.test`, `administrator@…`, `sales.manager@…`,
  `inventory.manager@…`, `customer.support@…` and `customer@dev.sweet.test`, all with the password in `DEV_SEED_PASSWORD`.
  It refuses to run when `NODE_ENV=production`.
- **Production:** create the real owner account with
  `ADMIN_EMAIL=… ADMIN_PASSWORD=… npm run admin:create` (see docs/DEPLOYMENT.md).

## Scripts (root)

| Script | What it does |
|---|---|
| `npm run dev` | API (tsx watch) + Vite dev server |
| `npm run build` | `prisma generate` → client build (`client/dist`) → server bundle (`server/dist/index.js`) |
| `npm start` | Production start (`node app.js`) |
| `npm run typecheck` / `npm run lint` | TypeScript (server + client) / ESLint |
| `npm test` | Server unit + **MySQL integration** tests, client unit tests |
| `npm run test:e2e` | Playwright against the production build (run `npm run build` first) |
| `npm run prisma:migrate:deploy` | Apply migrations (production-safe, never drops data) |
| `npm run seed:base` / `seed:dev` / `admin:create` | Seeds and admin bootstrap (see above) |

## Testing

```bash
npm test                         # needs TEST_DATABASE_URL pointing at a database whose name contains "test"
npm run build && npm run test:e2e
PW_CHANNEL=chrome npm run test:e2e   # use installed Chrome instead of `npx playwright install chromium`
```

Integration and e2e tests apply migrations to the **test** database with the non-destructive
`prisma migrate deploy`; they refuse to run if the database name doesn't contain `test`.

## Configuration principles

- **No invented business details.** Phone, email, WhatsApp, address, bank details, social links and policies
  start empty and are entered by an admin; the storefront hides anything not configured.
- **Secrets only in environment variables** (`.env` locally, cPanel's environment panel in production).
- **Honest integration status:** `GET /api/health` reports whether Paystack is `live`, `test` or `unconfigured`,
  and whether SMTP/media are configured. Nothing is faked when credentials are missing.
- **Developer credit:** "Made by X" in the footer comes from the `developer.credit` setting (default `X`).
