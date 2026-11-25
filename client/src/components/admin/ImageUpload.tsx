import { useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { toast } from 'sonner';
import { CSRF_HEADER } from '@shared/api';
import { api, ApiError, ensureCsrf } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';

const MAX_BYTES = 8 * 1024 * 1024;
const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';

/**
 * Shrinks big photos in the browser before upload (longest side ≤ maxSide, WebP or JPEG), so
 * pages stay fast on mobile data and the hosting disk fills slowly. Small images, PNGs with
 * transparency that are already small, and GIFs are sent as they are.
 */
async function shrink(file: File, maxSide: number): Promise<Blob> {
  if (file.type === 'image/gif') return file;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    return file;
  }
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  if (scale === 1 && file.size <= 400 * 1024) {
    bmp.close();
    return file;
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const encode = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.85));
  // WebP keeps transparency (logos); older Safari can't encode it and returns PNG → use JPEG then.
  let out = await encode('image/webp');
  if (!out || out.type !== 'image/webp') out = file.type === 'image/png' ? await encode('image/png') : await encode('image/jpeg');
  return out && out.size < file.size ? out : file;
}

async function uploadToCloudinary(blob: Blob): Promise<string | null> {
  let sig: { cloudName: string; apiKey: string; timestamp: number; folder: string; allowedFormats: string; signature: string };
  try {
    sig = await api('/admin/uploads/signature', { method: 'POST', body: {} });
  } catch (err) {
    if (err instanceof ApiError && err.status === 501) return null; // not configured → own disk
    throw err;
  }
  const fd = new FormData();
  fd.append('file', blob);
  fd.append('api_key', sig.apiKey);
  fd.append('timestamp', String(sig.timestamp));
  fd.append('folder', sig.folder);
  fd.append('allowed_formats', sig.allowedFormats);
  fd.append('signature', sig.signature);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`, { method: 'POST', body: fd });
  const data = (await res.json()) as { secure_url?: string; error?: { message: string } };
  if (!res.ok || !data.secure_url) throw new Error(data.error?.message ?? 'Upload failed');
  return data.secure_url;
}

/** Uploads an image and returns its URL: Cloudinary if configured, otherwise this server's /uploads. */
export async function uploadImage(file: File, maxSide = 1600): Promise<string> {
  if (!ACCEPT.split(',').includes(file.type)) throw new Error('Choose a JPEG, PNG, WebP or GIF image.');
  const blob = await shrink(file, maxSide);
  if (blob.size > MAX_BYTES) throw new Error('Images must be under 8 MB.');
  const remote = await uploadToCloudinary(blob);
  if (remote) return remote;
  let res: Response;
  try {
    res = await fetch('/api/admin/uploads', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': blob.type || 'image/jpeg', Accept: 'application/json', [CSRF_HEADER]: await ensureCsrf() },
      body: blob,
    });
  } catch {
    throw new Error('Network error — check your connection and try again.');
  }
  const data = (await res.json().catch(() => null)) as { url?: string; error?: { message?: string } } | null;
  if (!res.ok || !data?.url) throw new Error(data?.error?.message ?? (res.status === 413 ? 'Images must be under 8 MB.' : `Upload failed (${res.status})`));
  return data.url;
}

/** "Upload image" button: picks a file, uploads it and hands back the URL. */
export function ImageUploadButton({ onUploaded, label = 'Upload image', maxSide, className }: { onUploaded: (url: string) => void; label?: string; maxSide?: number; className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <label className={cn('inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-md border bg-background px-3 text-sm font-semibold hover:bg-muted focus-within:ring-2 focus-within:ring-ring/40', busy && 'pointer-events-none opacity-50', className)}>
      <ImagePlus className="size-4" /> {busy ? 'Uploading…' : label}
      <input
        type="file"
        accept={ACCEPT}
        className="sr-only"
        disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setBusy(true);
          try {
            onUploaded(await uploadImage(file, maxSide));
            toast.success('Image uploaded');
          } catch (err) {
            toast.error((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      />
    </label>
  );
}

/** URL text field with an upload button beside it and a small preview. */
export function ImageField({ value, onChange, inputProps, maxSide }: { value: string; onChange: (v: string) => void; inputProps?: Record<string, unknown>; maxSide?: number }) {
  return (
    <div className="flex items-center gap-2">
      {value ? <img src={value} alt="" className="size-9 shrink-0 rounded border bg-white object-contain" /> : null}
      <Input {...inputProps} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Upload, or paste https://…" className="min-w-0 flex-1" />
      <ImageUploadButton onUploaded={onChange} label="Upload" maxSide={maxSide} className="h-11" />
    </div>
  );
}
