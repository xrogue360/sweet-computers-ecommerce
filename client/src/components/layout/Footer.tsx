import { Link } from 'react-router';
import { Mail, MapPin, MessageCircle, Phone, Clock } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Logo } from './Logo';
import { api } from '@/lib/api';
import { Newsletter } from '@/components/home/Newsletter';
import { useCategories, useSettings } from '@/hooks/useStore';
import { whatsappLink } from '@/lib/utils';

const SOCIAL_LABELS: Record<string, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  x: 'X (Twitter)',
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
  tiktok: 'TikTok',
};

/** Only renders contact details an admin has actually configured — nothing is invented. */
export function Footer() {
  const { data: s } = useSettings();
  const { data: categories } = useCategories();
  const { data: pages } = useQuery({
    queryKey: ['public', 'pages'],
    queryFn: () => api<{ pages: { slug: string; title: string }[] }>('/pages').then((r) => r.pages),
    staleTime: 5 * 60_000,
  });
  const name = s?.['store.name'] || 'Sweet Computers and Communication';
  const email = s?.['contact.email'];
  const phone = s?.['contact.phone'];
  const wa = s?.['contact.whatsapp'] ? whatsappLink(s['contact.whatsapp']) : null;
  const address = s?.['contact.address'];
  const hours = s?.['contact.businessHours'];
  const socials = Object.entries(s?.['social.links'] ?? {}).filter(([, url]) => Boolean(url));
  const credit = s?.['developer.credit'];
  const hasContact = Boolean(email || phone || wa || address || hours);

  return (
    <footer className="mt-auto bg-navy text-white/80">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-4">
          <Logo onDark />
          {s?.['store.tagline'] && <p className="text-sm leading-relaxed">{s['store.tagline']}</p>}
          {socials.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Social media">
              {socials.map(([key, url]) => (
                <li key={key}>
                  <a href={url} target="_blank" rel="noopener noreferrer" className="rounded-md border border-white/15 px-2.5 py-1 text-xs hover:bg-white/10">
                    {SOCIAL_LABELS[key] ?? key}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-white">Categories</h2>
          <ul className="space-y-2 text-sm">
            {categories?.slice(0, 8).map((c) => (
              <li key={c.id}>
                <Link to={`/category/${c.slug}`} className="hover:text-cyan">
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-white">Help</h2>
          <ul className="space-y-2 text-sm">
            <li>
              <Link to="/account" className="hover:text-cyan">My account</Link>
            </li>
            <li>
              <Link to="/login" className="hover:text-cyan">Sign in</Link>
            </li>
            <li>
              <Link to="/contact" className="hover:text-cyan">Contact us</Link>
            </li>
            <li>
              <Link to="/faq" className="hover:text-cyan">FAQ</Link>
            </li>
            <li>
              <Link to="/sitemap" className="hover:text-cyan">Sitemap</Link>
            </li>
            {pages?.map((p) => (
              <li key={p.slug}>
                <Link to={`/pages/${p.slug}`} className="hover:text-cyan">{p.title}</Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-white">Support</h2>
          {hasContact ? (
            <ul className="space-y-3 text-sm">
              {phone && (
                <li className="flex gap-2">
                  <Phone className="mt-0.5 size-4 shrink-0 text-cyan" aria-hidden />
                  <a href={`tel:${phone.replace(/\s/g, '')}`} className="hover:text-cyan">{phone}</a>
                </li>
              )}
              {wa && (
                <li className="flex gap-2">
                  <MessageCircle className="mt-0.5 size-4 shrink-0 text-cyan" aria-hidden />
                  <a href={wa} target="_blank" rel="noopener noreferrer" className="hover:text-cyan">Chat on WhatsApp</a>
                </li>
              )}
              {email && (
                <li className="flex gap-2">
                  <Mail className="mt-0.5 size-4 shrink-0 text-cyan" aria-hidden />
                  <a href={`mailto:${email}`} className="break-all hover:text-cyan">{email}</a>
                </li>
              )}
              {address && (
                <li className="flex gap-2">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-cyan" aria-hidden />
                  <span className="whitespace-pre-line">{address}</span>
                </li>
              )}
              {hours && (
                <li className="flex gap-2">
                  <Clock className="mt-0.5 size-4 shrink-0 text-cyan" aria-hidden />
                  <span>{hours}</span>
                </li>
              )}
            </ul>
          ) : (
            <p className="text-sm text-white/60">Contact details will appear here once the store adds them.</p>
          )}
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white">Newsletter</h2>
            <p className="text-sm text-white/60">New arrivals and offers. Unsubscribe any time.</p>
          </div>
          <Newsletter compact source="footer" />
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-xs text-white/60 sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} {name}. All rights reserved.
          </p>
          {credit && <p>Made by {credit}</p>}
        </div>
      </div>
    </footer>
  );
}
