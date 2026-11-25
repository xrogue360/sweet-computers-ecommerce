/**
 * Go-live preflight. Run on the server (cPanel terminal) after building and migrating:
 *
 *   npm run preflight
 *
 * Checks configuration, database, migrations, accounts, payments and email, and prints
 * PASS / WARN / FAIL for each. Never prints secret values. Exits with code 1 if anything FAILs.
 * Read-only: it changes nothing.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(__dirname, '..');
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') process.loadEnvFile(envFile);

type Level = 'PASS' | 'WARN' | 'FAIL';
const results: { level: Level; check: string; detail: string }[] = [];
const add = (level: Level, check: string, detail = '') => results.push({ level, check, detail });
const e = process.env;
const isProd = (e.NODE_ENV || 'production') === 'production';

async function main() {
  // ── Runtime & configuration ──
  const [major, minor] = process.versions.node.split('.').map(Number);
  add(major! > 20 || (major === 20 && minor! >= 11) ? 'PASS' : 'FAIL', 'Node.js version', `v${process.versions.node} (needs ≥ 20.11)`);
  add(isProd ? 'PASS' : 'WARN', 'NODE_ENV', isProd ? 'production' : `"${e.NODE_ENV}" — the live site must run with NODE_ENV=production`);

  const appUrl = e.APP_URL ?? '';
  if (!appUrl) add('FAIL', 'APP_URL', 'not set');
  else if (!appUrl.startsWith('https://')) add(isProd ? 'FAIL' : 'WARN', 'APP_URL', `${appUrl} — must be https:// in production`);
  else if (appUrl.endsWith('/')) add('WARN', 'APP_URL', 'remove the trailing slash');
  else add('PASS', 'APP_URL', appUrl);

  const secret = e.SESSION_SECRET ?? '';
  add(secret.length >= 32 && !/CHANGE_ME/i.test(secret) ? 'PASS' : 'FAIL', 'SESSION_SECRET', secret.length >= 32 ? (/CHANGE_ME/i.test(secret) ? 'still the example value' : 'set') : 'missing or shorter than 32 characters');
  add(e.TRUST_PROXY === 'true' || e.TRUST_PROXY === '1' ? 'PASS' : 'WARN', 'TRUST_PROXY', e.TRUST_PROXY === 'true' || e.TRUST_PROXY === '1' ? 'true' : 'not true — behind cPanel/Passenger set TRUST_PROXY=true so rate limits see real visitor IPs');
  add(e.PORT && isProd ? 'WARN' : 'PASS', 'PORT', e.PORT && isProd ? 'set — under Passenger leave PORT unset' : 'not set (Passenger assigns it)');

  for (const [dir, label] of [['client/dist/index.html', 'Storefront build'], ['server/dist/index.js', 'Server build']] as const) {
    add(fs.existsSync(path.join(root, dir)) ? 'PASS' : 'FAIL', label, fs.existsSync(path.join(root, dir)) ? dir : `${dir} missing — run npm run build`);
  }

  // ── Email (customers must verify their email to sign in) ──
  const resend = Boolean(e.RESEND_API_KEY);
  const smtp = Boolean(e.SMTP_HOST);
  if (resend) add(/@/.test(e.MAIL_FROM ?? '') ? 'PASS' : 'FAIL', 'Email', /@/.test(e.MAIL_FROM ?? '') ? 'Resend configured' : 'RESEND_API_KEY set but MAIL_FROM has no address');
  else if (smtp) add(e.MAIL_FROM ? 'PASS' : 'WARN', 'Email', e.MAIL_FROM ? 'SMTP configured' : 'SMTP set but MAIL_FROM empty');
  else add(isProd ? 'FAIL' : 'WARN', 'Email', 'no provider — sign-up is paused and order emails are not sent (set RESEND_API_KEY + MAIL_FROM)');
  add(e.ADMIN_ALERT_EMAIL ? 'PASS' : 'WARN', 'ADMIN_ALERT_EMAIL', e.ADMIN_ALERT_EMAIL ? 'set' : 'empty — staff alerts (new orders, transfers, low stock) only appear in the admin bell');

  // ── Payments ──
  const sk = e.PAYSTACK_SECRET_KEY ?? '';
  const paystack = !sk ? 'unconfigured' : sk.startsWith('sk_live_') ? 'live' : 'test';
  if (paystack === 'live') add(e.PAYSTACK_PUBLIC_KEY?.startsWith('pk_live_') ? 'PASS' : 'WARN', 'Paystack', e.PAYSTACK_PUBLIC_KEY?.startsWith('pk_live_') ? 'live keys' : 'live secret key but public key is not pk_live_');
  else if (paystack === 'test') add(isProd ? 'WARN' : 'PASS', 'Paystack', isProd ? 'TEST keys — no real money is taken; switch to live keys to go live' : 'test keys');
  else add('WARN', 'Paystack', 'not configured — card payment is off');

  // ── Database ──
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient();
  try {
    const [{ v }] = await prisma.$queryRaw<{ v: string }[]>`SELECT VERSION() AS v`;
    add(/^(8|9)\./.test(v) ? 'PASS' : 'WARN', 'MySQL', `connected, version ${v}${/^(8|9)\./.test(v) ? '' : ' (MySQL 8+ expected)'}`);

    const local = fs.readdirSync(path.join(root, 'prisma/migrations')).filter((d) => fs.statSync(path.join(root, 'prisma/migrations', d)).isDirectory());
    const applied = await prisma.$queryRaw<{ migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }[]>`SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations`;
    const done = new Set(applied.filter((m) => m.finished_at && !m.rolled_back_at).map((m) => m.migration_name));
    const failed = applied.filter((m) => !m.finished_at && !m.rolled_back_at).map((m) => m.migration_name);
    const pending = local.filter((m) => !done.has(m));
    if (failed.length) add('FAIL', 'Migrations', `failed: ${failed.join(', ')}`);
    else add(pending.length ? 'FAIL' : 'PASS', 'Migrations', pending.length ? `${pending.length} not applied — run npm run prisma:migrate:deploy` : `${local.length} applied`);

    const roles = await prisma.role.count();
    add(roles > 0 ? 'PASS' : 'FAIL', 'Roles & permissions', roles > 0 ? `${roles} roles` : 'missing — run npm run seed:base');
    const owners = await prisma.user.count({ where: { isActive: true, role: { key: 'super_admin' } } });
    add(owners > 0 ? 'PASS' : 'FAIL', 'Super Admin account', owners > 0 ? `${owners} active` : 'none — create one with npm run admin:create');
    const devAccounts = await prisma.user.count({ where: { email: { endsWith: '@dev.sweet.test' } } });
    add(devAccounts && isProd ? 'FAIL' : 'PASS', 'Development accounts', devAccounts ? `${devAccounts} @dev.sweet.test accounts present${isProd ? ' — never run seed:dev on the live database' : ' (fine for development)'}` : 'none');
    const samples = await prisma.product.count({ where: { OR: [{ sku: { startsWith: 'DEV-' } }, { title: { startsWith: '[SAMPLE]' } }] } });
    add(samples && isProd ? 'WARN' : 'PASS', 'Sample products', samples ? `${samples} sample products present${isProd ? ' — unpublish or delete them before launch' : ' (fine for development)'}` : 'none');
    const live = await prisma.product.count({ where: { isPublished: true } });
    add(live > 0 ? 'PASS' : 'WARN', 'Published products', `${live}`);

    const setting = async <T,>(key: string) => (await prisma.setting.findUnique({ where: { key } }))?.value as T | undefined;
    const bank = await setting<{ enabled?: boolean; bankName?: string; accountName?: string; accountNumber?: string }>('bank.transfer');
    const bankOn = Boolean(bank?.enabled && bank.bankName && bank.accountName && bank.accountNumber);
    add(bank?.enabled && !bankOn ? 'FAIL' : 'PASS', 'Bank transfer', bankOn ? 'on' : bank?.enabled ? 'switched on but bank details are incomplete' : 'off');
    if (paystack === 'unconfigured' && !bankOn) add(isProd ? 'FAIL' : 'WARN', 'Payment methods', 'no way to pay — configure Paystack and/or bank transfer');
    const zones = await prisma.deliveryZone.count({ where: { isActive: true } });
    const pickups = await prisma.pickupLocation.count({ where: { isActive: true } });
    add(zones + pickups > 0 ? 'PASS' : 'WARN', 'Delivery', `${zones} delivery zone(s), ${pickups} pickup location(s)${zones + pickups ? '' : ' — physical products can’t be checked out'}`);

    const missing: string[] = [];
    if (!(await setting<string>('contact.email'))) missing.push('contact email');
    if (!(await setting<string>('contact.phone'))) missing.push('contact phone');
    if (!(await setting<string>('contact.address'))) missing.push('address');
    if (!(await setting<string>('store.logoUrl'))) missing.push('logo');
    add(missing.length ? 'WARN' : 'PASS', 'Business details', missing.length ? `not set: ${missing.join(', ')} (Admin → Settings)` : 'set');
    const credit = await setting<string>('developer.credit');
    if (!credit || credit === 'X') add('WARN', 'Developer credit', 'footer still reads “Made by X” — set it in Admin → Settings');
    const policies = await prisma.cmsPage.count({ where: { isPublished: true } });
    add(policies > 0 ? 'PASS' : 'WARN', 'Policy pages', policies > 0 ? `${policies} published` : 'none published (returns, privacy, terms) — Admin → Pages & policies');
  } catch (err) {
    add('FAIL', 'Database', `cannot connect or query: ${err instanceof Error ? err.message.split('\n').filter(Boolean).slice(-1)[0] : String(err)}`);
  } finally {
    await prisma.$disconnect();
  }

  const icon: Record<Level, string> = { PASS: '✓', WARN: '!', FAIL: '✗' };
  for (const r of results) console.log(`${icon[r.level]} ${r.level.padEnd(4)}  ${r.check.padEnd(22)} ${r.detail}`);
  const fails = results.filter((r) => r.level === 'FAIL').length;
  const warns = results.filter((r) => r.level === 'WARN').length;
  console.log(`\n${fails ? '✗' : '✓'} ${fails} failed, ${warns} warning(s), ${results.length - fails - warns} passed.${fails ? ' Fix the failures before going live.' : ''}`);
  process.exitCode = fails ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
