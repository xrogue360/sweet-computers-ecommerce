import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Cable, ChevronLeft, ChevronRight, Cpu, Laptop, Monitor, Pause, Play, Printer, Smartphone } from 'lucide-react';
import { optimizedImage, type BannerDTO } from '@shared/catalog';
import { Button } from '@/components/ui/button';

function CtaLink({ href, children, variant }: { href: string; children: React.ReactNode; variant: 'onDark' | 'onDarkOutline' }) {
  const external = /^https?:\/\//.test(href);
  return (
    <Button size="lg" variant={variant} asChild>
      {external ? <a href={href}>{children}</a> : <Link to={href}>{children}</Link>}
    </Button>
  );
}

const ICONS = [Laptop, Monitor, Cpu, Cable, Smartphone, Printer];

function Slide({ banner, storeName }: { banner: BannerDTO | null; storeName: string }) {
  const title = banner?.title ?? 'Computers, networking & communication gear — delivered across Nigeria';
  const subtitle = banner ? banner.subtitle : `Laptops, desktops, accessories, components, networking equipment and licensed software from ${storeName}.`;
  return (
    <div className="relative mx-auto grid min-h-[420px] max-w-7xl items-center gap-10 px-4 py-14 sm:py-20 lg:grid-cols-2">
      <div>
        <h1 className="text-4xl font-extrabold leading-[1.1] tracking-tight sm:text-5xl lg:text-[3.4rem]">{title}</h1>
        {subtitle && <p className="mt-5 max-w-xl text-base text-white/75 sm:text-lg">{subtitle}</p>}
        <div className="mt-8 flex flex-wrap gap-3">
          {banner ? (
            <>
              {banner.ctaLabel && banner.ctaUrl && (
                <CtaLink href={banner.ctaUrl} variant="onDark">{banner.ctaLabel} <ArrowRight /></CtaLink>
              )}
              {banner.secondaryCtaLabel && banner.secondaryCtaUrl && (
                <CtaLink href={banner.secondaryCtaUrl} variant="onDarkOutline">{banner.secondaryCtaLabel}</CtaLink>
              )}
            </>
          ) : (
            <>
              <CtaLink href="/shop" variant="onDark">Shop Now <ArrowRight /></CtaLink>
              <Button size="lg" variant="onDarkOutline" asChild><a href="#categories">Explore Categories</a></Button>
            </>
          )}
        </div>
      </div>
      {banner?.imageUrl ? (
        <picture className="hidden lg:block">
          {banner.mobileImageUrl && <source media="(max-width: 1023px)" srcSet={optimizedImage(banner.mobileImageUrl, 800)} />}
          <img src={optimizedImage(banner.imageUrl, 1200)} alt="" className="max-h-[380px] w-full rounded-2xl object-contain" />
        </picture>
      ) : (
        <div aria-hidden className="hidden grid-cols-3 gap-4 lg:grid">
          {ICONS.map((Icon, i) => (
            <div key={i} className="grid aspect-square place-items-center rounded-2xl border border-white/10 bg-white/5 backdrop-blur">
              <Icon className="size-10 text-cyan" strokeWidth={1.5} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** True when the visitor asked their OS for less motion (no auto-advance, no slide animation). */
function useReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduce, setReduce] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setReduce(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return reduce;
}

/** Admin-managed hero banners (HERO placement); falls back to the brand hero when none are active. */
export function HeroCarousel({ banners, storeName }: { banners: BannerDTO[]; storeName: string }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduce = useReducedMotion();
  const count = banners.length;
  // The first slide appears without animation; later slides slide in.
  const firstRender = useRef(true);
  useEffect(() => {
    firstRender.current = false;
  }, [index]);

  useEffect(() => {
    if (count < 2 || paused || reduce) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % count), 7000);
    return () => clearInterval(t);
  }, [count, paused, reduce]);

  const current = count ? banners[index % count]! : null;
  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured promotions"
      className="relative overflow-hidden bg-navy text-white"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(56,189,248,0.25),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(29,78,216,0.45),transparent_60%)]" />
      <div
        key={current?.id ?? 'default'}
        className={!firstRender.current && !reduce ? 'sc-slide-in' : undefined}
        aria-roledescription="slide"
        aria-label={count ? `${(index % count) + 1} of ${count}` : undefined}
      >
        <Slide banner={current} storeName={storeName} />
      </div>
      {count > 1 && (
        <div className="absolute inset-x-0 bottom-4 flex items-center justify-center gap-2">
          <button type="button" onClick={() => setIndex((i) => (i - 1 + count) % count)} className="grid size-8 place-items-center rounded-full bg-white/10 hover:bg-white/20" aria-label="Previous slide">
            <ChevronLeft className="size-4" />
          </button>
          {banners.map((b, i) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Go to slide ${i + 1}`}
              aria-current={i === index % count}
              className={`h-2 rounded-full transition-all ${i === index % count ? 'w-6 bg-white' : 'w-2 bg-white/40'}`}
            />
          ))}
          <button type="button" onClick={() => setIndex((i) => (i + 1) % count)} className="grid size-8 place-items-center rounded-full bg-white/10 hover:bg-white/20" aria-label="Next slide">
            <ChevronRight className="size-4" />
          </button>
          <button type="button" onClick={() => setPaused((p) => !p)} className="grid size-8 place-items-center rounded-full bg-white/10 hover:bg-white/20" aria-label={paused ? 'Play slideshow' : 'Pause slideshow'}>
            {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
          </button>
        </div>
      )}
    </section>
  );
}
