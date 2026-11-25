import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env';

/** Public URL prefix for images stored on the site's own disk. */
export const UPLOADS_PREFIX = '/uploads/';
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

/**
 * Where uploaded images live. Defaults to `uploads/` in the app folder (outside the git
 * checkout's tracked files, so `git pull` and rebuilds never touch it). Set UPLOAD_DIR to
 * keep it elsewhere.
 */
export function uploadDir(): string {
  return path.resolve(env.UPLOAD_DIR || path.join(projectRoot(), 'uploads'));
}

let root: string | undefined;
/** The app folder (the one whose package.json lists the workspaces), wherever the server was started from. */
function projectRoot(): string {
  if (root) return root;
  for (let dir = __dirname; ; dir = path.dirname(dir)) {
    try {
      if (JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).workspaces) return (root = dir);
    } catch {
      // no package.json here; keep walking up
    }
    if (path.dirname(dir) === dir) return (root = process.cwd());
  }
}

/** Detects the image type from the file's first bytes; the browser-sent type is not trusted. */
export function sniffImage(buf: Buffer): 'jpg' | 'png' | 'webp' | 'gif' | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'gif';
  return null;
}

/** Saves an image under uploads/YYYY/MM/<random>.<ext> and returns its site-relative URL. */
export async function saveImage(buf: Buffer): Promise<string | null> {
  const ext = sniffImage(buf);
  if (!ext) return null;
  const now = new Date();
  const sub = path.join(String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, '0'));
  const name = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
  const dir = path.join(uploadDir(), sub);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), buf, { flag: 'wx' });
  return `${UPLOADS_PREFIX}${sub.split(path.sep).join('/')}/${name}`;
}

/** Turns a site-relative URL (e.g. /uploads/…) into an absolute one for emails, Open Graph and JSON-LD. */
export function absoluteUrl(url: string): string {
  return url.startsWith('/') ? env.APP_URL + url : url;
}
