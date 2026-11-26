# Deploying to HorganHost (cPanel shared hosting)

> **Status: NOT YET VERIFIED ON HORGANHOST.** These steps were written for cPanel's
> "Setup Node.js App" (Phusion Passenger) and were smoke-tested locally with `node app.js`
> in production mode. They have not been run on the actual HorganHost plan. Complete
> step 0 first; if any capability is missing, deployment is **BLOCKED** until HorganHost enables it.

## 0. Verify the hosting plan first (required)

Log in to cPanel and confirm each item. Ask HorganHost support to enable anything missing.
Do **not** switch to a VPS, PHP or another provider without deciding that explicitly.

| Capability | Where to check in cPanel | Needed for |
|---|---|---|
| **Setup Node.js App** (Passenger) with Node **20.11+** (22 LTS preferred) | Software → Setup Node.js App | Running the API + serving the SPA |
| **Terminal** or **SSH access** | Advanced → Terminal, or Security → SSH Access | `npm install`, `prisma generate`, migrations |
| **MySQL 8** (or MariaDB ≥ 10.6 — MySQL 8 recommended) | Databases → MySQL Databases; check the version in phpMyAdmin | Database |
| **Environment variables** in the Node.js app screen | Setup Node.js App → your app | Secrets |
| **SSL (AutoSSL / Let's Encrypt)** | Security → SSL/TLS Status | HTTPS (required for secure cookies + Paystack webhooks) |
| **Email accounts / SMTP** | Email → Email Accounts → Connect Devices | Transactional email |
| **Cron Jobs** (optional) | Advanced → Cron Jobs | Optional clean-up tasks in later phases (the app works without cron) |
| Outbound HTTPS to `api.paystack.co` | Ask support | Payment verification (Phase 4) |

Record the plan's limits: **max MySQL connections per user**, **memory per process (often 512 MB–1 GB)**,
**entry processes**, **inodes**, and **disk quota**. `node_modules` is roughly 300–400 MB / ~40k files —
check it fits within the inode quota.

## HorganHost facts (checked 2026-11-26)

- Web server is **LiteSpeed** with `lsnode` (not Phusion Passenger); the app detects it via `LSNODE_SOCKET`.
- Database is **MariaDB 10.11** (not MySQL 8); migrations and the app work on it.
- **SSH works** (enabled by support): `ssh -i ~/.ssh/horganhost sweetcom@51.222.158.107` (key-based).
  npm runs in `~/nodevenv/sweetapp/24/lib`, where `package.json` is a symlink to `~/sweetapp`; the release's
  scripts change into the real app folder first.
- Live since 2026-11-26: app root `~/sweetapp`, Node 24.6.0, mode Production.

**Updating over SSH:** `npm run package` → copy the zip to `~/sweetapp` → `unzip -o` → in
`source ~/nodevenv/sweetapp/24/bin/activate && cd ~/sweetapp`: `npm install --omit=dev` (if dependencies changed)
→ `npm run db:setup` (needs the app's env vars in the shell) → `cloudlinux-selector restart --interpreter nodejs --app-root sweetapp`.

## Deploying without a terminal (cPanel buttons only)

Checked on HorganHost (account `sweetcom`): Setup Node.js App offers Node **24.6.0**, MySQL is **8.0**, SSL/TLS is
available, but **shell access is disabled** (SSH logs in, then says "Shell access is not enabled"). Until support
enables it, deploy with these steps; no commands are typed on the server. Tested end to end locally against an
empty database (install → db:setup twice → admin:create → preflight → start).

**On your PC**

1. `npm run package` → `release/sweet-release-<date>.zip` (about 1 MB: built site, migrations, setup tools,
   production `package.json`; never your `.env`).

**In cPanel (first time)**

2. **MySQL Database Wizard:** database `sweetcom_store`, user `sweetcom_app`, a long password made of **letters and
   numbers only** (symbols would need URL-encoding in `DATABASE_URL`), privileges **ALL PRIVILEGES**.
3. **Setup Node.js App → Create Application:** Node.js version **24.6.0**, Application mode **Production**,
   Application root `sweetapp` (NOT inside `public_html`), Application URL `sweetcomputersandcommunication.com`,
   Application startup file `app.js`. Click **Create**, then **Stop App**.
4. **File Manager →** open the `sweetapp` folder → **Upload** the zip → back in File Manager select it → **Extract**
   (into `/home/sweetcom/sweetapp`) → delete the zip.
5. **Setup Node.js App →** edit the app → **Environment variables → Add variable** for each:

   | Name | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `APP_URL` | `https://sweetcomputersandcommunication.com` |
   | `TRUST_PROXY` | `true` |
   | `DATABASE_URL` | `mysql://sweetcom_app:PASSWORD@localhost:3306/sweetcom_store?connection_limit=5&pool_timeout=20` |
   | `SESSION_SECRET` | 64 random letters/numbers (e.g. from a password generator) |
   | `RESEND_API_KEY`, `MAIL_FROM` | from Resend; `MAIL_FROM="Sweet Computers <no-reply@info.sweetcomputersandcommunication.com>"` |
   | `ADMIN_ALERT_EMAIL` | inbox for new-order alerts |
   | `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY` | when ready |

   Click **Save**.
6. Click **Run NPM Install** and wait for it to finish (a few minutes).
7. **Run JS script → `db:setup`**: creates the tables and the base data (safe to run again).
8. Owner account: add two temporary variables `ADMIN_EMAIL` and `ADMIN_PASSWORD` (12+ characters, letters, a number),
   **Save**, **Run JS script → `admin:create`**, then **delete both variables** and **Save** again.
9. **Start App** (or **Restart**). Open `https://sweetcomputersandcommunication.com/api/health`: it should show `"status":"ok","db":"ok"`.
10. **Run JS script → `preflight`** and fix anything marked FAIL.

**Updating the site later**

`npm run package` → upload the new zip into `sweetapp` → **Extract** and allow overwriting → delete the zip →
**Run NPM Install** (only needed if dependencies changed; harmless otherwise) → **Run JS script → `db:setup`** →
**Restart**. The `uploads/` folder (product images) is not in the zip, so it is never overwritten.

If a button run shows an error, copy the text into a message; the app's log is in `sweetapp/stderr.log` (or the
path shown in the Node.js app screen).

## 1. Create the MySQL database and user

1. cPanel → **MySQL Databases**.
2. **Create New Database**, e.g. `sweet` → cPanel names it `<cpaneluser>_sweet`.
3. **Add New User**, e.g. `sweetapp` → becomes `<cpaneluser>_sweetapp`. Use a long generated password.
4. **Add User To Database** → select both → grant **ALL PRIVILEGES** (Prisma migrations need CREATE/ALTER/INDEX/REFERENCES).
5. Build the connection string with the **exact** names cPanel shows (prefixes included). Host is usually `localhost`, port `3306`:

```
DATABASE_URL="mysql://<cpaneluser>_sweetapp:URL_ENCODED_PASSWORD@localhost:3306/<cpaneluser>_sweet?connection_limit=5&pool_timeout=20"
```

- URL-encode special characters in the password (`@` → `%40`, `#` → `%23`, `/` → `%2F`, `:` → `%3A`).
- `connection_limit=5` keeps Prisma well under typical shared-hosting per-user limits. If HorganHost
  allows fewer connections, lower it (minimum 2). Passenger may run more than one app process — total
  connections ≈ processes × connection_limit.

## 2. Upload the code

Option A (recommended) — **Git**: cPanel → *Git Version Control* → clone your private repository into e.g. `~/sweet-computers`.
Option B — upload a zip of the repository (without `node_modules`, `.env`, `dist`) via File Manager and extract to `~/sweet-computers`.

Keep the app **outside `public_html`** so source and `.env` are never web-accessible.

## 3. Create the Node.js application

cPanel → **Setup Node.js App** → **Create Application**:

| Field | Value |
|---|---|
| Node.js version | 22.x (or the newest LTS ≥ 20.11 offered) |
| Application mode | Production |
| Application root | `sweet-computers` |
| Application URL | your domain (e.g. `sweetcomputers.com.ng`) or a subdomain like `shop.…` |
| Application startup file | `app.js` |

Then add **Environment variables** (same screen) — see `.env.example` for descriptions:

| Name | Value |
|---|---|
| `NODE_ENV` | `production` |
| `APP_URL` | `https://sweetcomputersandcommunication.com` (no trailing slash; must be https) |
| `DATABASE_URL` | from step 1 |
| `SESSION_SECRET` | 64+ random chars: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `TRUST_PROXY` | `true` |
| `LOG_LEVEL` | `info` |
| `RESEND_API_KEY`, `MAIL_FROM`, `ADMIN_ALERT_EMAIL` | **Recommended email setup** — see “Email with Resend” below. `MAIL_FROM` must be on the domain you verified in Resend, e.g. `"Sweet Computers <no-reply@info.sweetcomputersandcommunication.com>"` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Alternative to Resend: a cPanel email account (e.g. `mail.sweetcomputersandcommunication.com`, port 465, secure `true`). Ignored when `RESEND_API_KEY` is set |
| `PAYSTACK_PUBLIC_KEY`, `PAYSTACK_SECRET_KEY` | Phase 4 — start with `pk_test_`/`sk_test_` keys |
| `UPLOAD_DIR` | Optional. Folder for uploaded images; defaults to `uploads/` in the app folder |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Optional. Store images in Cloudinary instead of on the server |

Do **not** set `PORT` — Passenger assigns it. (The app calls `listen('passenger')` when running under Passenger
and refuses to start in production without either Passenger or an explicit `PORT`.)

## 4. Install, build, migrate

Open **Terminal** (or SSH). Copy the "Enter to the virtual environment" command shown at the top of the
Node.js app page — it activates the right Node version — then:

```bash
source /home/<cpaneluser>/nodevenv/sweet-computers/22/bin/activate && cd ~/sweet-computers

npm ci --include=dev          # dev deps are needed to build (Vite, tsup, Prisma CLI)
npm run build                 # prisma generate → client/dist → server/dist/index.js
npm run prisma:migrate:deploy # applies migrations; never drops data
npm run seed:base             # roles, permissions, categories, empty settings (idempotent, safe to re-run)

# Create the real owner account (password is not stored in shell history if you prefix with a space)
 ADMIN_EMAIL='owner@sweetcomputersandcommunication.com' ADMIN_PASSWORD='a-strong-password-1' ADMIN_FIRST_NAME='…' ADMIN_LAST_NAME='…' npm run admin:create
```

> cPanel's **"Run NPM Install"** button runs a production-only install. Use the terminal command above
> instead, because building needs dev dependencies. Never run `npm run seed:dev` in production (it refuses anyway).

If the build is killed for memory, run it locally (`npm run build`) and upload `client/dist` and `server/dist`,
then on the server run `npm ci --omit=dev && npx prisma generate`.

## 5. Start / restart and verify

0. Run the **go-live preflight** in the terminal (inside the virtual environment, from the app folder):

   ```bash
   NODE_ENV=production npm run preflight
   ```

   It checks Node and MySQL versions, `APP_URL`/HTTPS, the session secret, builds, migrations, the Super Admin
   account, leftover development data, email, Paystack mode, bank transfer, delivery options, business details and
   policy pages. It prints PASS / WARN / FAIL for each line, never prints secret values, and changes nothing.
   **Fix every FAIL before going live**; read the warnings. (It needs the dev dependencies installed, as the build does.)
1. Setup Node.js App → **Restart**.
2. Check:
   - `https://sweetcomputersandcommunication.com/api/health` → `{"status":"ok","db":"ok",…}` and honest integration flags.
   - `https://sweetcomputersandcommunication.com/` loads the store; refresh on `https://sweetcomputersandcommunication.com/category/computers-laptops` still works (SPA fallback).
   - `https://sweetcomputersandcommunication.com/robots.txt` disallows `/admin`, `/account`, `/checkout`.
   - Sign in as the owner at `/login` → `/admin` shows the role and permissions.
3. Logs: the Node.js app writes to `~/sweet-computers/stderr.log` (path shown in the app screen). Logs are JSON lines.

**After every code update:** `git pull` (or upload) → `npm ci --include=dev` → `npm run build` →
`npm run prisma:migrate:deploy` → `npm run seed:base` → `NODE_ENV=production npm run preflight` → **Restart**.

### Go-live checklist

- [ ] Hosting plan verified (section 0) and HTTPS working.
- [ ] `npm run preflight` shows **0 failed**.
- [ ] Email: Resend domain verified; a test sign-up receives its verification link.
- [ ] Payments: Paystack **live** keys and live webhook URL set, and/or bank transfer details entered. One real low-value order paid and then refunded.
- [ ] Business details, logo, developer credit, and the returns/privacy/terms pages filled in (Admin → Settings, Pages & policies).
- [ ] Delivery zones and pickup locations reviewed (Admin → Delivery).
- [ ] Sample products removed; real products, prices and stock entered.
- [ ] Staff accounts invited with the right roles; the owner account uses a strong, unique password.
- [ ] Backups scheduled (section 8) and one restore tested.
- [ ] Submit `https://sweetcomputersandcommunication.com/sitemap.xml` in Google Search Console.
- [ ] Run Lighthouse (Chrome DevTools → Lighthouse) on the home, a category and a product page.

## 6. Domain, subdomain and SSL

### Your domain: `sweetcomputersandcommunication.com`

The live address is **https://sweetcomputersandcommunication.com** (no `www`). Visitors who type `www.sweetcomputersandcommunication.com` are redirected there
automatically (the app does this in production; it matters because sign-in, cart and checkout only accept requests
from the main address).

1. **Point the domain at HorganHost.** At the company where you bought the domain, set the nameservers to the two
   HorganHost gave you (`nsa1.webhostingbliss.com`, `nsa2.webhostingbliss.com`). Or keep your nameservers and add
   **A records** for `@` and `www` pointing to the server IP HorganHost gave you. Changes can take a few hours.
2. In cPanel, make sure `sweetcomputersandcommunication.com` is the account's main domain (or add it under **Domains**).
3. **SSL:** SSL/TLS Status → **Run AutoSSL**. The certificate must cover both `sweetcomputersandcommunication.com` and `www.sweetcomputersandcommunication.com`.
   Then **Domains → Force HTTPS Redirect** → on.
4. **Setup Node.js App → Application URL:** `sweetcomputersandcommunication.com`. Environment variables:

   | Variable | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `APP_URL` | `https://sweetcomputersandcommunication.com` (exactly; no `www`, no trailing slash) |
   | `TRUST_PROXY` | `true` |
   | `MAIL_FROM` | `"Sweet Computers <no-reply@info.sweetcomputersandcommunication.com>"` |
   | `ADMIN_ALERT_EMAIL` | the inbox that should get new-order alerts |
   | `DATABASE_URL`, `SESSION_SECRET`, `RESEND_API_KEY`, `PAYSTACK_*` | your own secret values (never in git) |

5. **Resend:** done. The verified sending domain is `info.sweetcomputersandcommunication.com`, so `MAIL_FROM` must use an address on it (e.g. `no-reply@info.sweetcomputersandcommunication.com`).
6. **Paystack:** Settings → API Keys & Webhooks → Webhook URL `https://sweetcomputersandcommunication.com/api/webhooks/paystack`.
7. After launch: add `https://sweetcomputersandcommunication.com` in Google Search Console and submit `https://sweetcomputersandcommunication.com/sitemap.xml`.
8. Check: `https://sweetcomputersandcommunication.com/api/health` shows `"status":"ok"`, and `https://www.sweetcomputersandcommunication.com` lands on `https://sweetcomputersandcommunication.com`.

### General notes

- Map the domain/subdomain to the app in the Node.js app's *Application URL*. cPanel writes the Passenger
  directives into that domain's `.htaccess` — don't remove them.
- Run **AutoSSL** (SSL/TLS Status → Run AutoSSL) and confirm `https://` works before going live.
- Force HTTPS: the app already sends HSTS; also enable cPanel *Domains → Force HTTPS Redirect*.
- **Single-domain deployment** is used: Express serves both `/api/*` and the built SPA, so there is no CORS
  or API-proxy configuration. (Serving `client/dist` separately from `public_html` is possible but not recommended:
  it would need an `.htaccess` SPA fallback and a reverse proxy for `/api`.)
- Paystack webhooks go to `https://sweetcomputersandcommunication.com/api/webhooks/paystack` — must be publicly reachable over HTTPS (see “Payments” below).

### Payments: Paystack and bank transfer

**Paystack (card, bank, USSD)**

1. In the Paystack dashboard open **Settings → API Keys & Webhooks**.
2. Copy the **Secret key** into `PAYSTACK_SECRET_KEY` and the **Public key** into `PAYSTACK_PUBLIC_KEY`
   (cPanel → Setup Node.js App → Environment variables, or `.env` locally). Never commit them. Restart the app.
   Start with the **test** keys (`sk_test_…`): checkout and orders show “Test mode — no real money”.
3. Set **Webhook URL** to `https://sweetcomputersandcommunication.com/api/webhooks/paystack` (do this for test and live separately).
   Leave `PAYSTACK_WEBHOOK_SECRET` empty — Paystack signs webhooks with your secret key.
4. You don't need to set a callback URL in Paystack; the store sends one with each payment.
5. Test: place an order, pay with one of Paystack's published test cards, and check that the order shows **Paid**
   and the admin gets a “New paid order” notification. `GET /api/health` shows `"paystack": "test"`.
6. To go live, swap in the `sk_live_`/`pk_live_` keys and set the live webhook URL. Paystack requires your
   business to be verified (“activated”) before live keys work.

How it's protected: the store asks Paystack's API to confirm every payment (it never trusts the browser),
checks the amount and currency match the order, and handles each payment exactly once even if Paystack
retries the webhook. Mismatched amounts are held for staff instead of being accepted.

**Bank transfer**

Admin → Settings → Bank transfer: switch it on and enter the bank name, account name and account number
(and optional instructions). Customers see these after placing the order, then tell the store they've paid;
staff confirm it in **Admin → Orders** after checking the bank statement.

**Stock holds:** unpaid Paystack orders hold their stock for `60 minutes`, bank-transfer orders for `48 hours`
(set in `server/src/services/orders/orders.ts`). After that the order is cancelled and the stock released —
unless a transfer has been reported, in which case it waits for staff.

**Refunds** are made in the Paystack dashboard (Transactions → Refund) or by bank transfer, then recorded on the
order with **Record a refund** so reports and the customer stay up to date.

### Email with Resend (required for sign-ups)

Customers must confirm their email address before they can sign in, so email has to work in production.
If neither Resend nor SMTP is configured, the sign-up page shows “Account sign-up is temporarily unavailable” (guest checkout still works).

1. Create an account at resend.com → **Domains → Add domain** → enter your domain (a subdomain such as `mail.sweetcomputersandcommunication.com` is fine).
2. Resend shows DNS records (SPF/MX on a `send` subdomain and a DKIM TXT record). In cPanel open **Domains → Zone Editor → Manage**
   for the domain and add each record exactly as shown. Optionally add a DMARC TXT record (`_dmarc`, e.g. `v=DMARC1; p=none;`).
3. Back in Resend click **Verify**; DNS can take from minutes to a few hours.
4. **API Keys → Create API key** with “Sending access” for that domain. Put it in `RESEND_API_KEY` (cPanel → Setup Node.js App →
   Environment variables) — never in the repository — and set `MAIL_FROM` to an address on the verified domain. Restart the app.
5. Check: `GET /api/health` reports `"email": "resend"`, and **Admin → Settings** shows “Sending through Resend”.
   Register a test account and confirm the link arrives (check spam the first time).

If a real customer can't receive the link, staff with customer-edit rights can use **Admin → Customers → Mark email as verified**
(recorded in the audit log).

## 7. Shared-hosting behaviour and limits

| Concern | How the app handles it |
|---|---|
| Process restarts (Passenger idles/restarts apps) | No in-memory state is relied on. Sessions, carts, orders, payments, inventory and rate limits live in MySQL. The settings cache is a 30-second read-through cache rebuilt from MySQL. SIGTERM closes DB connections cleanly. |
| No Redis | Rate limiting uses the `rate_limit_buckets` MySQL table (fixed windows; a burst at a window boundary can reach 2× the limit; each limited request costs two small queries). Old buckets are pruned opportunistically. |
| No background workers | Emails are sent inline with short timeouts; failures are recorded in `email_logs` and never break the request. Expired sessions are deleted lazily on access. Stock-reservation expiry (Phase 4) is handled on access as well. |
| Cron | Optional. Later phases document an optional cPanel cron for clean-up (e.g. `npm run maintenance`), but nothing depends on it. |
| MySQL connection cap | `connection_limit` in `DATABASE_URL` (default guidance 5). |
| Request size | JSON bodies limited to 200 KB; image uploads up to 8 MB. The admin resizes photos in the browser first (longest side 1600 px for products), so a typical product photo is 100–300 KB. |
| Uploaded images | Saved in `uploads/` (or `UPLOAD_DIR`) and count towards disk and inode quota. `git pull` and rebuilds never touch this folder; don't delete it when redeploying. |
| Logging & disk quota | `LOG_LEVEL=info` (JSON). Periodically truncate `stderr.log` (File Manager) or ask HorganHost about log rotation. |
| Error monitoring | Check `stderr.log` and `/api/health`. A free uptime monitor (e.g. pinging `/api/health`) is recommended. |

## 8. Backups and restore

**Database (do this before every migration):**
- cPanel → **Backup** → *Download a MySQL Database Backup* (`<cpaneluser>_sweet.sql.gz`), or
- Terminal: `mysqldump --single-transaction --routines -u <cpaneluser>_sweetapp -p <cpaneluser>_sweet | gzip > ~/backups/sweet-$(date +%F).sql.gz`
- Keep copies off the server. JetBackup (if HorganHost provides it) adds daily snapshots.

**Restore:** cPanel → Backup → *Restore a MySQL Database Backup*, or
`gunzip < file.sql.gz | mysql -u <cpaneluser>_sweetapp -p <cpaneluser>_sweet`, then **Restart** the app.

**Media:** uploaded images are in the app's `uploads/` folder (or `UPLOAD_DIR`). Include that folder in your backups (cPanel → Backup, or download it with File Manager → Compress). If you use Cloudinary instead, back up with its export feature.
**Code/config:** the Git repository; keep a secure offline copy of the environment variables.

**Migrations safety:** only ever run `prisma migrate deploy` in production. Never run `prisma migrate dev`,
`migrate reset` or `db push` against the production database.

## 9. Troubleshooting

| Symptom | Fix |
|---|---|
| "Invalid environment configuration" in `stderr.log` | A required variable is missing or invalid; the message names it. |
| `APP_URL must use https://` | Set `APP_URL` to the https URL. |
| `P1001 Can't reach database` | Check host (`localhost`), port, prefixed DB/user names, URL-encoded password, user added to DB. |
| `P1017 / too many connections` | Lower `connection_limit`. |
| Prisma "Query engine library … not found" | Run `npx prisma generate` **on the server** (after `npm ci`) so the Linux engine is downloaded. |
| 503 / app not starting | Startup file must be `app.js`; check Node version ≥ 20.11; run `npm run build`. |
| Logins work but immediately sign out | Site not on HTTPS (cookies are `Secure` in production) or `TRUST_PROXY` not `true`. |
| "Your session expired. Please refresh" on forms | CSRF cookie blocked or `APP_URL` doesn't match the domain users visit (Origin check). |
