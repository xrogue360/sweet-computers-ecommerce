# Progress report

> **Phase order note:** Phase 4 (orders and payments) was built after Phases 5 and 6, at the owner's request.
> **Testing note:** at the owner's request, from Phase 5 onward **no new automated tests are written**. Existing suites, lint, typecheck and the build are still run each phase, and new features are checked by hand.

## Change · 2026-11-26 · Live domain sweetcomputersandcommunication.com

- In production the app now redirects `www.<domain>` to the host in `APP_URL` (301 for page loads, 308 for form posts). Without it, visitors on `www.` would see the site but every sign-in, cart and checkout request would fail the CSRF origin check. Checked in production mode: www (any letter case) redirects with path and query kept; the main domain is served normally.
- DEPLOYMENT.md has a step-by-step section for the domain (DNS, SSL, Force HTTPS, the exact environment values, Resend, Paystack webhook, Search Console); the placeholder "your-domain" is replaced everywhere.
- The store name is now "Sweet Computers and Communication" (singular), matching the domain: defaults, logo text, page title, emails, SEO and docs. The product category "Communications" (phones, tablets) is unchanged.

## Change · 2026-11-25 · Image uploads stored on the server (Cloudinary optional)

- Admins can upload images straight from their computer or phone for products, categories, brand logos, banners (desktop and mobile), the store logo and the default share image.
- The browser shrinks large photos first (WebP, or JPEG on browsers that can't make WebP). The server checks the file type from its bytes (JPEG, PNG, WebP, GIF only, max 8 MB), saves it as `uploads/YYYY/MM/<random>.<ext>` and serves it from `/uploads/…` with a one-year cache. Each upload is written to the audit log.
- Uploading needs one of: products, categories, promotions or settings write permission.
- Image fields accept `/uploads/…` paths as well as https:// links. Emails, Open Graph and structured data turn them into full URLs.
- Cloudinary still works if its keys are set; otherwise images go to the server. Back up the `uploads/` folder (see DEPLOYMENT.md).

## Phase 7 — Security, performance, SEO & deployment readiness · Status: **PARTIALLY COMPLETE** (all changes made and checked locally; Lighthouse itself and the HorganHost deployment not run) · 2026-11-24

**Security**

- **Fixed (production only):** the security policy only allowed images from Cloudinary, but admins can paste product, banner and logo images from any HTTPS address. Those images would have been blocked on the live site. Images now allow any HTTPS source; scripts, styles, fonts and connections stay locked to the site itself.
- **Fixed (production only):** the inline script that applies dark mode before first paint was blocked by the production policy, causing a light-theme flash. It's now a small file (`/theme-init.js`), which is allowed.
- Added a `Permissions-Policy` header that turns off camera, microphone, location, USB and payment-request APIs the store never uses.
- Order and verification links carry access tokens in the URL. These are now masked (`t=[redacted]`) in error logs. Order pages are also `noindex` and disallowed in `robots.txt`, along with `/forgot-password` and `/newsletter/`.
- Review (no change needed): parameterised SQL only (no unsafe raw queries), no `dangerouslySetInnerHTML`, HTML-escaped emails and invoices, CSV formula-injection guard, bcrypt hashing, session rotation on sign-in, HttpOnly/SameSite cookies (Secure in production), double-submit CSRF with an Origin check, rate limits on every auth endpoint, signed Paystack webhooks, a signature-scoped Cloudinary upload (image formats, 8 MB), log redaction of cookies and passwords, and generic 500 errors with no stack traces.
- Known trade-off: registering with an email that already has a verified account says so (409). This is common for shops; password reset doesn't reveal accounts.
- **`npm audit`: 4 high-severity findings, accepted for now.** All four are in the Prisma command-line tool's config loader: `deepmerge-ts` (stack exhaustion on recursive objects) and `effect` (a regex denial-of-service), pulled in by `prisma` → `@prisma/config`. That code runs only when you run Prisma commands (migrate/generate) on your own config files, never while serving web requests, so visitors can't trigger it. The only fix is upgrading to Prisma 7, a breaking major upgrade. Plan it as a separate task and re-run `npm audit --omit=dev` before launch.

**Performance** (measured on the production build in the browser; Lighthouse itself wasn't run here)

- Removed the animation library (`framer-motion`) and replaced its two uses with CSS animations that respect “reduce motion”. This saves about 48 KB gzipped of JavaScript on every page.
- Self-hosted the Inter font (`@fontsource-variable/inter`) instead of Google Fonts. That removes a render-blocking third-party stylesheet and two extra connections; the site now makes **no third-party requests**.
- **Layout shift (CLS)** went from 0.106 on home and 0.366 on product/category pages to **0.000** on all three. The causes were a category-menu placeholder 4px shorter than the real menu, and a short page-loading placeholder that let the footer jump.
- Initial JavaScript is about 224 KB compressed in 11 files, CSS is 11 KB, and hashed assets are cached for a year.

**SEO & accessibility**

- Home page now has `Organization` and `WebSite` (with a site search action) structured data. Only details actually entered in settings are included (logo, social links, contact), so nothing is invented.
- Added `og:site_name` on every page and a proper title for `/shop`.
- Home-page accessibility check: page language set, one `h1`, skip link, every image has alt text, every form field is labelled, and every visible control has a name.
- Fixed (from Phase 2): the desktop category menu overflowed sideways at about 1,000–1,100 px wide. It now fits (and wraps if needed), menu items no longer break across lines, and the last menus open leftwards so they stay on screen.

**Deployment readiness**

- New `npm run preflight` (`prisma/preflight.ts`): a read-only go-live check that prints PASS/WARN/FAIL and exits non-zero on any failure. It never prints secrets. Run against the dev database in production mode, it correctly failed on 4 real gaps (http APP_URL, no email provider, dev accounts present, no payment method).
- DEPLOYMENT.md: preflight step and a go-live checklist.
- **Still blocked:** actual deployment to HorganHost (plan capabilities unverified, see DEPLOYMENT.md section 0), and SIGTERM shutdown on Linux.

## Phase 4 — Orders, Paystack & bank transfer · Status: **PARTIALLY COMPLETE** (built and checked by hand on the dev site; Paystack itself not yet tested — needs your test keys; no new automated tests, by request) · 2026-11-24

**What works now**

- **Placing an order** (`POST /api/checkout/place`): the cart is re-priced, stock, coupon and delivery are re-checked, and the order is created in one database transaction. Stock is **reserved** with a guarded update, so two customers can never both buy the last unit. Coupon use is counted at the same time, and the cart is emptied (saved-for-later items stay).
- **Paystack:** the customer is sent to Paystack's hosted checkout and comes back to their order page, where the store asks Paystack's API to confirm the payment. The signed webhook (`/api/webhooks/paystack`) confirms it too. Both paths are idempotent: the amount and currency must match, and each payment is processed exactly once. A failed or abandoned payment can be retried from the order page with “Pay now”.
- **Bank transfer:** the order page and email show the bank details, amount and reference. The customer reports the transfer, and staff confirm or reject it in admin (a rejection gives the customer 24 more hours).
- **On payment:** stock moves from reserved to sold, an invoice number is issued, digital licences are issued (via the Phase 6 entitlement service), the customer is emailed, and staff are notified. If someone pays after their hold expired, the order is reinstated if stock allows; otherwise it's flagged for staff to restock or refund.
- **Expiry:** unpaid orders are cancelled and their stock released when their hold passes (60 min Paystack / 48 h transfer). This runs on access (checkout, order pages, admin list), so no background worker is needed.
- **Customer order page** (`/order/<number>`): status progress (with pickup wording), payment panel, bank details with copy buttons, tracking, history, printable invoice, and cancel (unpaid) or request cancellation (paid). Guests open it with a signed link from their email; signed-in customers see it from My account → Orders.
- **Admin → Orders:** search and filters, plus a “Needs attention” view (transfers to verify, cancellation requests). Order detail has items and totals, customer, delivery, payments with confirm/reject, forward-only fulfilment (with courier and tracking, and an optional customer email at each step), cancel (with restock), record refund, decline a cancellation request, staff notes, invoice, and a printable packing slip. Every action is permission-checked and audited.
- **Emails:** bank details, payment received, transfer received/rejected, processing, packed/ready for pickup, shipped (with tracking), out for delivery, delivered/collected, cancelled, refunded.

**Checked by hand (dev site, bank-transfer path):** placed an order (1 unit reserved), reported the transfer, staff confirmed it (paid, invoice issued, a second confirm refused), then moved it Processing → Ready for pickup → Collected. Stock went 20 → 19 exactly once, and each step produced its email. Shipping a pickup order was refused. A second order was cancelled by the customer and its stock released. A wrong or missing order link returns 404, and an unsigned webhook returns 401. Existing server tests pass (87/87).

**Not done / limits**

- **Paystack hasn't been run for real yet**: it needs your test keys in `.env` (see DEPLOYMENT.md → Payments). The code follows Paystack's documented initialise/verify/webhook API.
- Refunds aren't sent to Paystack automatically; staff refund in the Paystack dashboard and then record it.
- No returns (RMA) flow yet. Customers request cancellation; returns are handled by staff by hand.
- No proof-of-payment upload for transfers (the customer gives the payer name and a note instead).
- The packing slip is the browser's print of the admin order page.

**Noticed in passing (Phase 2, not changed):** at window widths around 1,000–1,100 px, the storefront's top category menu is slightly wider than the screen, so the page can scroll sideways a little.

## Change — Email verification required before sign-in (Resend) · 2026-11-24

- Registration no longer signs the customer in. It sends a verification link and shows a “Check your email” screen with a resend button.
- Signing in with an unverified address is refused (403 `EMAIL_NOT_VERIFIED`) and a fresh link is sent. Clicking the link verifies the address and signs the customer in (guest cart and wishlist carry over); the welcome email and “new customer” staff alert are sent at that point.
- Re-registering an unverified address resends the link instead of erroring. `POST /api/auth/resend-verification` is public, rate-limited per IP and per address, and gives the same answer whether or not the account exists.
- Existing sessions belonging to unverified accounts are ended. Staff accounts (invite / `admin:create`) are already verified and unaffected.
- Email can now go through **Resend** (`RESEND_API_KEY`, HTTPS API — recommended) or SMTP. In production, sign-up is paused with a clear message if neither is configured.
- Admins can mark a customer's email as verified manually (audited).
- Existing server and e2e tests were updated for the new flow; no new test suites were added.
- **Needs from you:** a Resend account, your domain verified there (DNS records in cPanel Zone Editor), and `RESEND_API_KEY` + `MAIL_FROM` set — see DEPLOYMENT.md “Email with Resend”.

## Phase 6 — Promotions, reviews, support, content, digital & reports · Status: **PARTIALLY COMPLETE** (built and hand-checked; no new automated tests, by request) · 2026-11-23

Not deployed. Anything that depends on real orders (verified-purchase reviews, licence delivery, sales reports, coupon redemption counts) works in code but has no data until Phase 4 creates orders.

### Implemented

**Promotions** (admin → Promotions & banners; permission `promotions.write`)
- **Coupons:** create, edit and remove. Percentage (with a maximum), fixed amount, or free delivery. Optional minimum spend, total and per-customer limits, start/expiry dates, active flag, and a **stackable** flag. Used coupons are deactivated rather than deleted, to keep order history. A coupon's code can't change after it has been used.
- **Automatic promotions:** product and/or category campaigns (a category includes its subcategories). Percentage, fixed amount per item, or free delivery, with a date window and priority. They're evaluated live in the cart and checkout quote, so start and end dates take effect with no scheduled job.
- **Stacking rules:** the best single promotion applies per cart line (promotions never stack on each other). A **non-stackable coupon is refused** when a promotion applies, with a clear message. Discounts never exceed the subtotal.
- The product page shows a "10% off in cart"-style badge while a promotion applies. The cart and checkout list each promotion and the coupon separately.
- **Banners:** a hero carousel and a homepage promo strip, each with text, images, two buttons, order and a show-from/until window.
- **Homepage sections:** show, hide and reorder; hand-pick products and set limits for product rows; write the "Why shop with us" items (the section stays hidden until real content exists).
- **Newsletter** (`newsletter.manage`): subscriber list, search, manual unsubscribe, and CSV export of active subscribers. New subscribers get a welcome email with a **signed one-click unsubscribe link** (`/newsletter/unsubscribe`). Bulk campaign sending isn't built in; export to an email service instead (shared-hosting mail limits).

**Reviews**
- **Customers:** signed-in customers with a verified email write or edit **one review per product** (enforced by the database). Every submission and edit goes to **moderation**. The "Verified purchase" badge comes only from a real paid order. Customers can report reviews (once each) and see their own reviews in their account.
- **Admin** (`reviews.moderate`): pending, reported, approved and rejected queues; approve, reject, and dismiss reports. Ratings and review counts are recalculated from approved reviews.

**Support**
- **Contact and FAQ:** a `/contact` page with a ticket form (optional order number, linked only if it belongs to that email or account, plus a spam honeypot) and the WhatsApp, phone, email, address and hours **only as configured in Settings**. A `/faq` page groups the admin-written questions.
- **Customers:** customers get an emailed reference number. Signed-in customers can see and reply to their tickets under Account → Support.
- **Admin** (`support.manage`): support inbox with status tabs, search, priority, assignee, a threaded conversation, and replies emailed to the customer. Also FAQ management.

**Content pages** (`settings.write`)
- Policy and info pages at `/pages/:slug`, written in a small, safe Markdown subset with no raw HTML. There are prompts to create Privacy, Terms, Returns, Shipping and Warranty pages, but **no policy text is pre-written**.
- Published pages appear in the footer's Help column and in the sitemap, with SEO meta and a 404 for unknown pages.

**Notifications**
- **Staff alerts:** the staff bell shows new customers, reviews to moderate, reported reviews, new support requests and customer replies, and low stock. Each is also emailed to `ADMIN_ALERT_EMAIL` if it's set.
- **Customer emails:** ticket received, staff reply, newsletter welcome, licence issued, and **back in stock**.
- **Back-in-stock:** out-of-stock products and options show "Notify me". Each subscriber is emailed once when stock is restored, whether from the inventory screen or the product editor.

**Digital delivery**
- **Licence providers:** each digital product chooses how licences are issued. **SweetTime** has a defined integration point but is deliberately **not implemented**, so no licence logic is invented; it needs that system's API details. Until then, licences are fulfilled manually.
- **Issuing:** `issueEntitlements(orderId)` creates and issues licences only for **PAID** orders and is safe to call more than once. Phase 4 will call it when payment is confirmed.
- **Admin and account:** Admin → Digital delivery lists items awaiting fulfilment, and staff issue a key or link manually (the customer is emailed). Account → Downloads & licences shows a licence only once it's issued.

**Reports** (`dashboard.view`; cost-based reports also need `products.read`)
- Sales by day, product performance (with margin from the current cost price), stock valuation, new customers, coupon usage, and reviews.
- Each has a date range and **CSV download**, and exports are audit-logged.

### Checks run
- Lint and typecheck: ✅ pass.
- Existing server tests: ✅ 86/86. Existing client tests: ✅ 10/10.
- Production build: ✅ pass.
- Existing e2e suite: **not re-run**.
- **Manual checks** against the running dev API, with test data removed afterwards:
  - A category promotion applied ₦7,800 off in the cart and showed its badge on the product page; a non-stackable coupon was refused while it applied.
  - A review went into the moderation queue; a support ticket was created.
  - A policy page was published and served; an unknown page returned 404.
  - A stock alert was recorded; the inventory report returned rows.
  - The admin Promotions screen and the Contact page were checked in the browser.
- **Fixed:** the spam honeypot returned a validation error, which would tell bots about the trap. It now silently "accepts" and discards.

### Not covered by automated tests (by request)
All Phase 6 features above: the promotion engine and stacking, coupon/promotion/banner/home-section admin, reviews and moderation, support tickets, FAQ and pages, back-in-stock emails, newsletter unsubscribe, digital entitlements and reports.

### Outstanding
- **Phase 4** (still skipped): orders, Paystack, bank transfers, invoices, delivery tracking and order emails. These unlock real data for verified reviews, licence delivery, sales reports and coupon redemption counts.
- **Phase 7:** security hardening review, performance and Lighthouse, final SEO, HorganHost deployment checks.
- The SweetTime licensing connection needs its API documentation and credentials from the SweetTime team.

---

## Phase 5 — Admin dashboard · Status: **PARTIALLY COMPLETE** (built and hand-checked; no automated tests for the new admin features, by request) · 2026-11-23

Not deployed. Order-related admin (order list, manual payment review, refunds, packing slips) depends on Phase 4 and isn't built yet.

### Implemented

All admin endpoints live under `/api/admin`. Each route checks the matching permission on the server, the admin menu shows only what the role can use, and sensitive actions are written to the audit log.

- **Dashboard** (`dashboard.view`): revenue, orders, pending orders and transfers awaiting verification, customers (total and new), products (total and published), low-stock and out-of-stock counts, a daily revenue chart (hover tooltips and a table view), top sellers, revenue by category, payments by method, and a "needs restocking" list, with a date-range filter. Everything is queried live from MySQL, with no hard-coded numbers. Order-based figures show 0 until Phase 4 creates orders, and the page says so.
- **Products** (`products.read` / `products.write`):
  - **List:** search, status and stock filters, cost price shown, stock levels, one-click publish/unpublish.
  - **Editor:** basics, pricing (regular, sale and private cost), inventory, **variants** (SKU, options, prices, stock, active flag), images (by URL, or uploaded to Cloudinary when configured), categories (the first is primary), filter attributes, specifications, warranty, tags, video, dimensions, SEO, and software details for digital products.
  - **Validation:** SKUs must be unique across products and variants, a sale price must be below the regular price, and slugs are generated automatically and kept unique.
  - **Deleting:** products with orders can't be deleted, only unpublished. A removed variant that has order history is deactivated instead of deleted.
  - **CSV:** bulk import (validate first; all-or-nothing; create or update simple products by SKU; brands created as needed) and CSV export. Export guards against spreadsheet formula injection and includes a byte-order mark so Excel reads it correctly.
- **Categories and brands** (`categories.write`): category tree with create, edit, nest, reorder, hide/show and SEO fields. Circular nesting is prevented. Categories with products or subcategories can't be deleted. Renaming a category or brand refreshes product search text.
- **Inventory** (`inventory.read` / `inventory.write`):
  - **Stock view:** every stock item (simple products and variants) with on hand, reserved and available, filterable by low or out of stock.
  - **Adjustments:** add/remove or set an exact count. Each needs a reason, uses **optimistic locking** (a stale edit is refused with "stock changed while you were editing"), can't go below zero or below reserved units, and is recorded in the per-item **history** with who made it.
  - **Low-stock alerts:** crossing the threshold creates a staff notification (the bell in the admin header) and an email to `ADMIN_ALERT_EMAIL` if configured.
- **Customers** (`customers.read` / `customers.write`): search, status filter, order count and total spent, a detail view (addresses, orders, activity), and disable/enable. Disabling signs the customer out everywhere.
- **Staff** (`staff.manage`): add staff by email with a role. New people get a single-use set-password link valid for 72 hours; if email isn't configured, the link is shown once to the Super Admin to share privately. Existing customer accounts are promoted. Roles can be changed or removed, and staff disabled. **You can't change your own access**, and **at least one active Super Admin must always remain**. Access changes sign the person out so the new permissions apply immediately.
- **Store settings** (`settings.write`):
  - Integration status (SMTP, alert email, Paystack, Cloudinary).
  - Branding (name, tagline, logo, developer credit), contact details, social links, announcement bar, SEO defaults, maintenance mode.
  - **Bank transfer details:** enabling them requires a bank name, account name and a 10-digit NUBAN account number.
  - Every key is validated; the storefront picks up changes immediately.
- **Delivery** (`settings.write`): delivery zones (states, base fee, free-delivery threshold, delivery days, state/city rate overrides, no duplicate rates) and pickup locations. Zones used by past orders are deactivated instead of deleted.
- **Media:** `POST /api/admin/uploads/signature` gives the browser a short-lived signed Cloudinary upload, so files never touch the shared-hosting disk. Without Cloudinary credentials it returns a clear 501 and admins paste image URLs instead.

### Checks run
- Lint and typecheck: ✅ pass.
- Existing server tests: ✅ 86/86. Existing client tests: ✅ 10/10.
- Production build: ✅ pass.
- Existing e2e suite: **not re-run** this phase.
- **Manual checks** in the browser and against the API as the dev Super Admin:
  - Dashboard, product list, and opening and saving a variant product.
  - CSV import dry run with bad rows (rejected, nothing written), then a real import.
  - Stock adjustment: a stale version was refused, negative stock was blocked, and the low-stock notification fired.
  - Settings validation and the bank-transfer rule; the upload endpoint without Cloudinary.

**Fixed while checking:**
- Admin toggle switches covered their own labels (the knob wasn't anchored).
- Filter dropdowns stretched to full width (conflicting Tailwind classes).
- An unfriendly "received NaN" price error message.
- **Search suggestions** could miss an exact brand match when many similar brands existed. Brands are now ranked by how many search words they match. The existing tests caught this.

### Not covered by automated tests (by request)
All new Phase 5 admin endpoints and pages: role-based access per module, product create/update/variant sync, import/export, inventory locking and history, staff safeguards, settings and delivery validation.

### Outstanding
- **Phase 4** (skipped): orders, Paystack, bank-transfer verification, invoices, delivery tracking and order emails, plus their admin screens.
- **Phase 6:** promotions, coupons and banners admin, homepage section management, review moderation, newsletter, support tickets, digital delivery and reports.
- Cloudinary, SMTP and admin alert email need environment variables before uploads and emails work.

---

## Phase 3 — Cart, wishlist, checkout flow & customer dashboard · Status: **COMPLETE (verified locally)** · 2026-11-23

Not deployed. Payment and order placement are Phase 4 by design, so checkout currently ends at a Payment step that says so plainly and charges nothing.

### Implemented

**Cart (MySQL-backed, server-authoritative)**
- Guest carts are identified by an HttpOnly cookie; only an HMAC of its token is stored. Signed-in customers have one account cart.
- **Merging on sign-in and registration:** a guest cart merges into the account cart. Quantities are summed and capped, saved-for-later state is respected, the coupon carries over, and the guest cart and cookie are removed. This runs in a transaction.
- Add, update quantity, remove and save for later / move to cart. Variant products require an option, and out-of-stock items can't be added.
- Quantities are capped by **real availability** (onHand − reserved) and a per-line maximum (20; 5 for digital).
- **Every view re-prices from the live catalog.** Lines never store prices, so price changes apply immediately. If stock drops, quantities are lowered with a notice. Out-of-stock or unpublished items are flagged and block checkout until resolved. Saved items don't count toward totals.
- **Coupons** are validated on the server: percentage (with max cap), fixed and free shipping; active window, expiry, total usage limit, per-customer limit, and minimum spend (with the amount in the message). Coupons are re-checked whenever the cart changes. Discounts never exceed the subtotal and **totals can never go negative**. Money is Decimal throughout, rounded to kobo. Combining coupons with automatic promotions comes in Phase 6.
- **Delivery estimates** use only admin-configured zones and rates: a city rate, then a state rate, then the zone's base fee; the cheapest zone wins; free-shipping thresholds apply after the discount. States with no zone are simply not offered — no fictional rates.

**Checkout flow** (`/checkout`: Details → Delivery → Review → Payment)
- Guest or signed-in checkout, with a sign-in prompt for guests. Contact details are prefilled for account holders, and the recipient defaults to the contact person.
- Delivery to a Nigerian address (36 states + FCT, validated), or pickup from configured locations. Digital-only carts skip shipping.
- Account holders can use or save addresses.
- `POST /api/checkout/quote` re-prices, re-checks stock and the coupon, prices delivery, and returns blocking problems such as "We don't currently deliver to Zamfara". It also records the contact email on the cart, the foundation for abandoned-cart recovery.
- The draft is kept in sessionStorage so a refresh doesn't lose progress.
- The Payment step shows Paystack and bank-transfer availability **as actually configured** ("Not configured" / "Test mode" / "Available"). It states clearly that online payment is the next build stage and nothing has been charged. No order is created and no stock is reserved yet; that happens atomically at payment time in Phase 4.

**Wishlist:** for signed-in customers. Hearts on cards and product pages update instantly (rolled back on error), with a header count and `/account/wishlist`. Guests are sent to sign in.

**Storefront updates**
- Product cards: Add to cart for simple items, "Choose options" for variant products, "Out of stock" disabled, plus the wishlist heart.
- Product page: quantity stepper, Add to cart, **Buy now** (adds the item and goes to checkout), wishlist, delivery/digital note, and a **sticky add-to-cart bar on phones**. The Phase 2 "checkout is being added" note is removed.
- Quick view gains Add to cart.
- Header gains a cart icon with item count and a wishlist icon with count.
- Cart page: quantity steppers, save for later and move back, remove, coupon form, delivery estimator, summary, problem banners and recommendations.

**Customer dashboard:** Overview, **Orders** (real data; empty until Phase 4), **Wishlist**, **Addresses** (exactly one default is kept; deleting the default promotes another; up to 20), Profile, and Password & security.

**Dev sample data (`npm run seed:dev`, development only):** three `[SAMPLE]` delivery zones (Lagos with an Ikeja city rate and a ₦500,000 free-delivery threshold, South West, and FCT & North Central), one `[SAMPLE]` pickup point, and four `SAMPLE…` coupons including an expired one. All fees are illustrative.

### Migrations
None. Phase 3 uses tables already in the Phase 1 schema (carts, cart_items, wishlist_items, addresses, coupons, delivery_zones, delivery_rates, pickup_locations).

### Tests — executed, results

| Suite | Result |
|---|---|
| Lint · Typecheck | ✅ pass |
| Server unit + MySQL integration | ✅ 86 / 86 (22 new) |
| Client unit | ✅ 10 / 10 |
| Production build | ✅ |
| Playwright e2e on the production build (desktop + Pixel 7) | ✅ 30 passed, 4 skipped (device-specific) |

- **New unit tests:** coupon rules and edge cases, kobo rounding, totals never negative, quantity caps from raw stock, and checkout/address validation.
- **New integration tests:** cookie-isolated guest carts; variant and stock enforcement with capping; quantity updates, save for later and removal; cross-cart access returns 404; live re-pricing, stock reductions with notices, out-of-stock and unpublished flags; coupon validation and re-validation as the cart changes; delivery quotes (base fee, city override, uncovered state, pickup, digital, free threshold, free-shipping coupon); checkout options; cart merge on login; wishlist; address default rules and protection of other users' addresses; empty orders list.
- **New e2e tests:** a guest goes from add to cart → quantity → SAMPLE10 coupon → contact → delivery → review (₦59,600 total) → payment step; an uncovered state is refused and pickup works instead; Buy now; guest wishlist prompts sign-in; registration keeps the guest cart; wishlist page; address book; empty orders; mobile sticky add-to-cart.

**Fixed during verification:**
- Quantity caps were first derived from the display stock status, which hides exact counts when stock isn't low. That could have let a customer add 20 when only 7 existed. Caps now use raw availability, with a unit test for it.
- Blank optional address fields were stored as `""` instead of NULL (a Zod ordering issue). They now store as NULL.
- On phones, the account dashboard overflowed sideways because the grid column sized to the 6-item account menu, pushing "Add address" off-screen. Account, shop, cart and checkout grids now use `minmax(0,1fr)` columns.
- Integration tests now hide or unpublish their uniquely-named data afterwards, so it doesn't appear in the shared test-database storefront used by e2e.

### Outstanding / notes
- **Phase 4 next:** order creation with atomic stock reservation, Paystack (needs your test keys), bank-transfer orders, invoices, delivery tracking, and order emails. Until then the Orders page stays empty and nothing can be charged.
- Real delivery zones, pickup points and coupons need admin screens (Phases 5–6). Until then they exist only as `[SAMPLE]` dev data, so a production deployment would offer **no delivery** until an admin adds zones.
- Wishlist is for signed-in customers only (guests are asked to sign in). No guest wishlist merge.
- Tax is reported as ₦0.00 and not added on top; how VAT is presented is a business decision for you to confirm.

---

## Phase 2 — Storefront, catalog & search · Status: **COMPLETE (verified locally)** · 2026-11-23

Not deployed. HorganHost verification is still outstanding (unchanged from Phase 1).

### Implemented

**Catalog API**
- `GET /api/products` — listing for shop, category (includes visible subcategories) and search, with filters for brand, price range, in-stock, minimum rating, condition and any attribute (`attr.ram=16GB,32GB`). Sorts: best match, newest, price ↑/↓, popularity, rating and discount. Pagination (12/24/48). Facets (brands, price range, conditions, attribute values with counts) ignore the active filters, so options don't disappear when you select one. Invalid filters return 400 with per-field errors.
- **Search** (no external engine; suits shared hosting): a punctuation-insensitive `products.searchText` column covering title, brand, categories, product/variant SKUs and tags, so "wifi" matches "Wi-Fi" and "devnetax1800" matches `DEV-NET-AX1800`. All words must match. Results are ranked in-process (exact SKU, then title prefix, title word, brand, popularity). **Typo tolerance:** when nothing matches, unknown words are corrected to the nearest catalog term (edit distance ≤ 1–2, never applied to model numbers) and the page says "Showing results for …".
- `GET /api/products/suggest` — instant suggestions (products, categories, brands; rate-limited).
- `GET /api/search/history` and `DELETE` — optional account search history for signed-in customers.
- `GET /api/products/:slug` (detail), `/related`, `/reviews` (approved reviews only, with distribution; authors shown as first name + last initial), `/products/by-ids` (recently viewed / compare), `/products/recommended` (based on recently viewed categories, falling back to featured/best sellers), `GET /api/brands`.
- Storefront visibility: published products that aren't filed only under hidden categories. **Cost price is never selected** for storefront responses (explicit Prisma `select`, covered by tests).
- Stock shown as in stock / "Only N left" (at or below the low-stock threshold) / out of stock, computed as onHand − reserved per product or variant. Digital or untracked items are always in stock.
- Prices: sales only count when the sale price is positive and below the regular price. Denormalised `price` ("from" price for variant products) and `discountPercent` columns are maintained by `services/catalog/denormalize.ts`, which later admin phases must call after any price, review or catalog edit.
- `GET /api/home` — homepage built from admin-controlled `home_sections` (visibility, order, optional hand-picked `productIds`/`categorySlugs`/`limit` in config) plus active HERO/HOME_PROMO banners within their date windows. Empty sections are hidden. **"Why Shop With Us" only appears when an admin has written its content**, and the reviews section only shows real approved reviews.
- `POST /api/newsletter` — idempotent subscribe that responds identically whether or not the email was already subscribed; rate-limited and audited.
- **SEO:** `/sitemap.xml` (home, shop, visible categories, published products). Server-side meta injection into the SPA's `index.html` for every page: title, description, canonical URL, Open Graph/Twitter tags, Product + Offer/AggregateOffer + AggregateRating (only when real reviews exist) and BreadcrumbList JSON-LD. Unknown products/categories return **HTTP 404** with noindex. Private pages are noindex.

**Storefront UI**
- Header search (desktop inline, mobile full-width): an accessible combobox with keyboard navigation, instant suggestions, typo correction notice and recent searches (account history when signed in, this browser otherwise).
- Homepage: admin-managed hero carousel (autoplay with pause, keyboard and reduced-motion support; falls back to the brand hero), Shop by Category, Featured, Latest Arrivals, Best Sellers, Special Offers, Laptop Collection, Computer Accessories, Networking & Communications, Recommended, Recently Viewed, Reviews and Newsletter. Mobile shelves swipe; desktop shows grids.
- Product cards: photo (Cloudinary responsive `srcset`) or category placeholder art, brand, title, price with strike-through and −% badge, condition/digital badges, real ratings only, stock, quick view and compare.
- Listing pages (`/shop`, `/search`, `/category/:slug`): desktop sidebar or mobile filter sheet, removable filter chips, sort, pagination, all state in the URL (survives refresh and sharing), skeletons and empty states.
- Product page: breadcrumbs, gallery with hover zoom, lightbox and thumbnails, variant picker (unavailable and sold-out combinations marked; the chosen variant goes in the URL), per-variant price/stock/SKU, warranty, specifications table, description, digital software details, reviews with distribution, related products, Share (Web Share API or copy link), Compare, and "Ask about this product" on WhatsApp — only when an admin has configured a WhatsApp number.
- Compare page (up to 4 products, union of specs). Recently viewed is stored per browser.
- Footer newsletter signup.

**Dev sample data** — `npm run seed:dev` now also creates 26 `[SAMPLE]` products (`DEV-` SKUs, fictional "(Sample)" brands, illustrative prices, variants, stock levels, a digital licence, sample reviews from dev accounts) and 2 `[SAMPLE]` hero banners. It is development-only and never runs in production.

### Migrations
- `20261123034810_catalog_pricing` — `products.price`, `products.discountPercent`, and sort indexes.
- `20261123040330_product_search_text` — `products.searchText` (nullable `TEXT`).
- Note: the first attempt at the search-text migration failed on the local **dev** database (MySQL doesn't allow a default on `TEXT`). It applied nothing. I marked it rolled back, removed its history row, and regenerated it as a nullable column. The dev data was untouched and no database was reset.

### Tests — executed, results

| Suite | Result |
|---|---|
| Lint · Typecheck (server + client) | ✅ pass |
| Server unit + MySQL integration (`npm test -w server`) | ✅ 64 / 64 (30 new: search normalisation, typo correction, ranking, pricing, stock, query parsing, meta escaping; listing/facets/sorts/filters/pagination, hidden and draft exclusion, cost-price leakage, search and suggestions, search history, detail/variants, related/reviews/by-ids/recommended, home sections, newsletter, sitemap, structured data and 404 meta) |
| Client unit (`npm test -w client`) | ✅ 10 / 10 |
| Production build + `NODE_ENV=production node app.js` smoke test | ✅ product page HTML has title, canonical and Product/AggregateOffer/BreadcrumbList JSON-LD; unknown product returns 404; sitemap lists 83 URLs; no errors logged |
| Playwright e2e on the production build (desktop Chrome + Pixel 7) | ✅ 21 passed, 3 skipped (device-specific tests) — covers homepage, typo search → results → product, URL filters and sort that survive reload, mobile filter sheet, variant switching, specs and reviews tabs, compare plus recently viewed, server-side SEO/sitemap/404 |

**Fixed during verification:**
- Searching "wifi router" found nothing: hyphenated words didn't match. This led to the normalised `searchText` design.
- The footer newsletter field reused the "Email address" label, colliding with the login/register forms. It now has a distinct label.
- The review summary lacked "out of 5" context and announced counts twice to screen readers.

### Outstanding / notes
- **Not in Phase 2 by design:** add-to-cart, wishlist, buy-now and sticky mobile add-to-cart (Phase 3), delivery estimates (Phase 4: no delivery rates exist yet, so none are shown), review submission and back-in-stock alerts (Phase 6), and admin screens for products, banners and home sections (Phase 5; data can be managed in the database meanwhile). Until Phase 3, the product page shows a one-line note that the online cart and checkout are being added. **Remove it in Phase 3.**
- The newsletter stores subscribers without double opt-in; confirmation emails and unsubscribe links arrive with newsletter management in Phase 6.
- Search runs `LIKE` scans over `searchText`. That's fine for thousands of products on shared hosting; past ~50k products, consider a FULLTEXT index on `searchText`.
- Lighthouse audits remain scheduled for Phase 7.

### Next-phase readiness
Phase 3 (cart, wishlist, checkout flow, auth integration, customer dashboard) can start. The card and product page have clear slots for cart and wishlist controls, and variant/stock data is already per SKU.

---

## Phase 1 — Foundation · Status: **COMPLETE (verified locally)** · 2026-11-23

Deployment on HorganHost itself is **not yet verified** (see "Outstanding" below).

### Implemented

**Architecture & tooling**
- npm workspaces monorepo: `/client` (React SPA), `/server` (Express API), `/prisma`, `/shared` (code used by both).
- TypeScript strict everywhere; ESLint (flat config); Vitest; Playwright.
- Server bundled by tsup into a single CommonJS file (`server/dist/index.js`) that Passenger can load via the root `app.js`.
- Express serves the built SPA with immutable caching for hashed assets and an `index.html` fallback, so refreshing client routes works.
- Listens on `PORT`, or `listen('passenger')` under cPanel Passenger; refuses a silent fixed port in production. Graceful shutdown on SIGTERM.

**Database (MySQL 8 + Prisma, `provider = "mysql"`)** — full normalised schema for all later phases (53 tables):
users, roles, permissions, role_permissions, sessions, auth_tokens, rate_limit_buckets, addresses, categories, brands,
products (+ full-text index), product_categories, product_images, product_variants, attributes, category_attributes,
product_attribute_values, inventory (with `reserved` + optimistic `version`), inventory_transactions (unique idempotency key),
back_in_stock_alerts, carts, cart_items, wishlist_items, search_history, orders (separate order/payment/fulfilment statuses,
money snapshots, reservation expiry), order_items (price snapshots), order_status_history, payments, payment_events
(unique event key for webhook idempotency), invoices, delivery_zones, delivery_rates, pickup_locations, shipments,
digital_entitlements (pluggable license provider, e.g. SweetTime), reviews (one per customer per product), review_reports,
coupons, coupon_redemptions, promotions (+ product/category links), banners, home_sections, newsletter_subscribers,
support_tickets/messages, faq_items, notifications, email_logs, settings, cms_pages, audit_logs.
All money is `DECIMAL(14,2)`; cost prices are admin-only fields.

**Seeds**
- `seed:base` (production-safe, idempotent, never overwrites): 19 permissions, 5 staff roles (Super Admin, Administrator,
  Sales Manager, Inventory Manager, Customer Support), the brief's 8 categories / 47 subcategories, 6 filter attributes,
  15 settings with **empty** business details, 14 homepage section toggles.
- `seed:dev` (refuses in production): one `@dev.sweet.test` account per role + one customer.
- `admin:create`: creates or promotes the real owner account.

**Auth foundation (API)**
- Register, login, logout, `GET /auth/me`, email verification, resend verification, forgot/reset password, profile update, change password.
- Cookie sessions stored in MySQL (random token in an HttpOnly, SameSite=Lax, Secure-in-production cookie; only an HMAC of the token is stored). Session rotation on login; all sessions revoked on password reset; other sessions revoked on password change.
- bcrypt password hashing (pure JS — no native build on shared hosting); timing-equalised login for unknown emails.
- Single-use, expiring, hashed tokens for verification (48 h) and reset (1 h), consumed atomically.
- Role-based permissions enforced server-side (`requirePermission`, `requireStaff`); `/api/admin/session`, `/api/admin/roles` (staff.manage), `/api/admin/audit-logs` (audit.read).
- Security: Helmet with CSP (Paystack/Cloudinary allow-listed), double-submit CSRF + Origin check, durable MySQL rate limiting (login per IP and per email, register, forgot/reset, verify), Zod validation with per-field errors, 200 KB body limit, audit log of sensitive actions, no stack traces to clients.
- Email: Nodemailer over SMTP with polished, escaped HTML templates (verification, welcome, password reset, password changed). Without SMTP, dev prints to console and production records `skipped` in `email_logs` — never reports a fake send.
- `GET /api/health` reports DB status and honest integration status (Paystack `live`/`test`/`unconfigured`, SMTP, media).
- `robots.txt` excludes admin, account, checkout, cart, auth pages and the API.

**Client foundation**
- Brand design system (deep navy, electric blue, subtle cyan, refined grays, Inter), light/dark mode, shadcn-style components (Button, Input/Field with aria wiring, Card, Badge, Alert, Skeleton, EmptyState, Sheet, DropdownMenu), toasts, error boundary, code-split routes, loading skeletons, skip link, reduced-motion support.
- Storefront shell: announcement strip (admin setting), sticky header with logo (admin setting or wordmark), desktop category mega-menu, accessible mobile menu, account menu; footer that shows **only admin-configured** contacts/socials plus the "Made by X" credit.
- Pages: Home (hero + live Shop by Category), Category landing (breadcrumbs, subcategories, honest empty state), Login, Register, Forgot/Reset password, Verify email, Account (overview with verify-email banner, profile, password & security), Admin shell (overview with permissions, roles matrix, audit log), custom 404, maintenance-mode screen (staff bypass).

### Tests — executed, results

| Suite | Command | Result |
|---|---|---|
| Lint | `npm run lint` | ✅ 0 problems |
| Typecheck (server + client) | `npm run typecheck` | ✅ pass |
| Server unit + **MySQL 8.0.46 integration** | `npm test -w server` | ✅ 34 / 34 |
| Client unit | `npm test -w client` | ✅ 6 / 6 |
| Production build | `npm run build` | ✅ client + server bundle |
| Production start smoke (`NODE_ENV=production node app.js`) | manual curl checks | ✅ health ok, SPA deep links 200, API 404 JSON, immutable asset caching, missing asset 404, CSP/HSTS headers, Secure cookies |
| Playwright e2e (desktop Chrome + Pixel 7) on the production build | `PW_CHANNEL=chrome npm run test:e2e` | ✅ 9 passed, 1 skipped (mobile-only test on desktop project) |

Integration tests cover: health, category tree, empty settings, robots.txt, CSRF (missing token, foreign origin), registration (hashing, session cookie, verification email, duplicates, validation), login/logout and server-side session invalidation, disabled accounts, durable rate limiting (429 after 8 attempts), single-use email verification, password reset (non-enumerating, single-use, expiry, revokes sessions), profile and change-password (keeps only current session), role permissions for customer / Customer Support / Administrator / Super Admin, staff-login audit, API 404, malformed JSON, framework 4xx mapping.

E2E covers: home + categories, SPA refresh on a deep link, 404, register → account → sign out → sign in (wrong then right password), client validation, `/admin` guard, mobile menu navigation.

Bugs found and fixed during verification: missing `/assets/*` returned 500 (now 404); sign-out from `/account` raced the auth guard and landed on `/login` (sign-out now performs a full page load to `/`, which also clears cached private data).

### Migrations
- `prisma/migrations/20261123025752_init` — initial schema (applied to local MySQL 8.0 dev and test databases).

### Required environment variables
`NODE_ENV`, `APP_URL`, `DATABASE_URL`, `SESSION_SECRET` (required); `TRUST_PROXY`, `LOG_LEVEL`, `SESSION_TTL_DAYS`, SMTP_* + `MAIL_FROM` + `ADMIN_ALERT_EMAIL` (email), `PAYSTACK_*` (Phase 4), `CLOUDINARY_*` (Phase 5); dev/test only: `API_PORT`, `DEV_SEED_PASSWORD`, `TEST_DATABASE_URL`. See `.env.example`.

### Outstanding / blockers
- **HorganHost capabilities not yet verified** (Node.js app manager, Node ≥ 20.11, terminal/SSH, MySQL 8, env vars, SSL). Deployment status: **BLOCKED until checked** — see docs/DEPLOYMENT.md step 0. Nothing has been deployed.
- **SMTP not configured** — emails are logged/skipped, not sent. Needs a cPanel mailbox or provider credentials.
- **Business details not provided** — contacts, address, bank details, social links, logo and policies are intentionally empty until an admin enters them (settings admin UI arrives in Phase 5; values can be set via the `settings` table meanwhile).
- **Developer credit** reads "Made by X" as written in the brief — set `developer.credit` to the real name.
- SIGTERM graceful shutdown could not be exercised on Windows; it will be confirmed on the Linux host.
- Lighthouse audits and SSR/prerendering for SEO are scheduled for Phase 7.
- Known limitation (documented): fixed-window rate limiting allows a 2× burst across a window boundary.

### Run locally
See README → "Local development". Short version: `npm install`, copy `.env.example` → `.env`, `npx prisma migrate dev`, `npm run seed:base`, `npm run seed:dev`, `npm run dev`.

### Next-phase readiness
Phase 2 (storefront: homepage sections, categories, product listing/detail, search & filters, responsive design) can start: the catalog schema (products, variants, attributes, images, brands, banners, home sections, full-text index) and the storefront shell are in place.
