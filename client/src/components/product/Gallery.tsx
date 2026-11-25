import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ZoomIn } from 'lucide-react';
import { optimizedImage, type ProductImageDTO } from '@shared/catalog';
import { ProductImage } from './ProductBits';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

/**
 * Product gallery: hover-to-zoom on desktop (pointer: fine), tap to open a full-screen
 * viewer on touch devices, keyboard-accessible thumbnails and arrows.
 */
export function Gallery({ images, title, categorySlug }: { images: ProductImageDTO[]; title: string; categorySlug?: string | null }) {
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const [lightbox, setLightbox] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const current = images[index] ?? null;
  const go = (d: number) => setIndex((i) => (i + d + images.length) % images.length);

  if (!current) {
    return <ProductImage image={null} categorySlug={categorySlug} title={title} className="rounded-xl border" />;
  }

  return (
    <div className="space-y-3">
      <div
        ref={frame}
        className="relative overflow-hidden rounded-xl border bg-white"
        onMouseMove={(e) => {
          if (!window.matchMedia('(pointer: fine)').matches) return;
          const r = frame.current!.getBoundingClientRect();
          setZoom({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 });
        }}
        onMouseLeave={() => setZoom(null)}
      >
        <button type="button" className="block w-full cursor-zoom-in" onClick={() => setLightbox(true)} aria-label="Open full-size image">
          <ProductImage image={current} title={title} eager sizes="(min-width: 1024px) 50vw, 100vw" />
        </button>
        {zoom && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-white bg-no-repeat"
            style={{
              backgroundImage: `url("${optimizedImage(current.url, 1600)}")`,
              backgroundSize: '220%',
              backgroundPosition: `${zoom.x}% ${zoom.y}%`,
            }}
          />
        )}
        <span className="pointer-events-none absolute bottom-3 right-3 grid size-9 place-items-center rounded-full bg-background/90 shadow" aria-hidden>
          <ZoomIn className="size-4" />
        </span>
        {images.length > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} className="absolute left-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-background/90 shadow" aria-label="Previous image">
              <ChevronLeft className="size-5" />
            </button>
            <button type="button" onClick={() => go(1)} className="absolute right-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-background/90 shadow" aria-label="Next image">
              <ChevronRight className="size-5" />
            </button>
          </>
        )}
      </div>
      {images.length > 1 && (
        <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Product images">
          {images.map((img, i) => (
            <li key={img.url + i} className="shrink-0">
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-current={i === index}
                aria-label={`Show image ${i + 1} of ${images.length}`}
                className={cn('size-16 overflow-hidden rounded-lg border-2 bg-white sm:size-20', i === index ? 'border-primary' : 'border-transparent')}
              >
                <img src={optimizedImage(img.url, 160)} alt="" loading="lazy" className="size-full object-contain" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={lightbox} onOpenChange={setLightbox}>
        <DialogContent title={`${title} — image ${index + 1}`} className="max-w-5xl bg-white p-2 sm:p-4">
          <img src={optimizedImage(current.url, 1600)} alt={current.alt || title} className="mx-auto max-h-[80dvh] w-auto object-contain" />
          {images.length > 1 && (
            <div className="mt-2 flex justify-center gap-2">
              <button type="button" onClick={() => go(-1)} className="grid size-10 place-items-center rounded-full border" aria-label="Previous image"><ChevronLeft /></button>
              <button type="button" onClick={() => go(1)} className="grid size-10 place-items-center rounded-full border" aria-label="Next image"><ChevronRight /></button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
