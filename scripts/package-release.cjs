/**
 * Builds a ready-to-upload release for hosting WITHOUT a terminal (cPanel File Manager +
 * "Setup Node.js App" buttons).
 *
 *   npm run package        → release/ folder and release/sweet-release-<date>.zip
 *
 * The zip holds the built site, the database migrations, the setup tools compiled to plain
 * JavaScript, and a production-only package.json whose scripts the Node.js app screen can run:
 *   db:setup      apply migrations + base data (safe to repeat)
 *   admin:create  create the Super Admin (reads ADMIN_EMAIL / ADMIN_PASSWORD env vars)
 *   preflight     go-live check
 * No secrets are included: .env is never copied.
 */
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'release');
const app = path.join(out, 'app');
const run = (cmd) => execSync(cmd, { cwd: root, stdio: 'inherit' });
const version = (pkg) => JSON.parse(fs.readFileSync(path.join(root, 'node_modules', pkg, 'package.json'), 'utf8')).version;

/** Wraps a shell command so it runs in the real app folder (resolving the package.json symlink). */
function inAppFolder(cmd) {
  if (cmd.includes("'")) throw new Error('command must not contain single quotes');
  return `node -e "process.chdir(require('path').dirname(require('fs').realpathSync('package.json')));require('child_process').execSync('${cmd}',{stdio:'inherit'})"`;
}

async function main() {
  if (!process.argv.includes('--skip-build')) run('npm run build');

  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(app, { recursive: true });
  const copy = (rel) => fs.cpSync(path.join(root, rel), path.join(app, rel), { recursive: true });
  copy('app.js');
  copy('client/dist');
  fs.mkdirSync(path.join(app, 'server/dist'), { recursive: true });
  fs.copyFileSync(path.join(root, 'server/dist/index.js'), path.join(app, 'server/dist/index.js'));
  copy('prisma/schema.prisma');
  copy('prisma/migrations');

  // Setup tools: TypeScript → single CommonJS files (node_modules stay external).
  const esbuild = require('esbuild');
  await esbuild.build({
    entryPoints: { 'seed-base': 'prisma/seed-base.ts', 'create-admin': 'prisma/create-admin.ts', preflight: 'prisma/preflight.ts' },
    absWorkingDir: root,
    outdir: path.join(app, 'tools'),
    outExtension: { '.js': '.cjs' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    packages: 'external',
    logLevel: 'warning',
  });

  // Production-only package.json, pinned to the exact versions tested locally.
  const server = JSON.parse(fs.readFileSync(path.join(root, 'server/package.json'), 'utf8'));
  const deps = Object.fromEntries(Object.keys(server.dependencies).map((d) => [d, version(d)]));
  deps.prisma = version('prisma'); // CLI, needed for "prisma migrate deploy"
  const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const pkg = {
    name: rootPkg.name,
    version: rootPkg.version,
    private: true,
    description: rootPkg.description,
    engines: rootPkg.engines,
    // cPanel/CloudLinux runs npm from ~/nodevenv/<app>/<ver>/lib, where package.json is a symlink to
    // the app folder; each script first moves to the real app folder so relative paths work.
    scripts: {
      start: 'node app.js',
      postinstall: inAppFolder('npx prisma generate'),
      'db:setup': inAppFolder('npx prisma migrate deploy && node tools/seed-base.cjs'),
      'admin:create': inAppFolder('node tools/create-admin.cjs'),
      preflight: inAppFolder('node tools/preflight.cjs'),
    },
    prisma: { schema: 'prisma/schema.prisma' },
    dependencies: Object.fromEntries(Object.entries(deps).sort()),
    allowScripts: Object.fromEntries(['prisma', '@prisma/client', '@prisma/engines'].map((p) => [`${p}@${version(p)}`, true])),
  };
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');

  // Zip the CONTENTS of release/app (Windows 10+ and macOS ship bsdtar, which writes zip).
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const zip = path.join(out, `sweet-release-${stamp}.zip`);
  // On Windows use the built-in bsdtar explicitly (Git Bash's GNU tar can't write zip files).
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  execSync(`"${tar}" -a -c -f "../${path.basename(zip)}" ${fs.readdirSync(app).map((n) => `"${n}"`).join(' ')}`, { cwd: app, stdio: 'inherit' });
  const mb = (fs.statSync(zip).size / 1024 / 1024).toFixed(1);
  console.log(`\n✓ Release ready: release/${path.basename(zip)} (${mb} MB)\n  Upload it with cPanel File Manager and follow docs/DEPLOYMENT.md → "Deploying without a terminal".`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
