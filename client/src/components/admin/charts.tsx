/**
 * Admin charts: plain SVG/HTML, no chart library (keeps the admin bundle small).
 * Conventions: one measure per chart (never two y-scales), a single brand hue for one series,
 * validated categorical slots (--viz-1/--viz-2) for parts of a whole, 4px rounded bar ends,
 * 2px gaps, hover tooltips with hit targets larger than the marks, and a table view for every chart.
 */
import { useState, type ReactNode } from 'react';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const dayLabel = (date: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-NG', { ...opts, timeZone: 'UTC' });

/** Every day from..to (inclusive), so days with nothing show as zero, not gaps. */
export function fillDays<T extends { date: string }>(from: string, to: string, rows: T[], empty: (date: string) => T): T[] {
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const out: T[] = [];
  for (let d = new Date(`${from.slice(0, 10)}T00:00:00Z`); iso(d) <= to.slice(0, 10); d = new Date(d.getTime() + 86_400_000)) {
    out.push(byDate.get(iso(d)) ?? empty(iso(d)));
  }
  return out;
}

/** "View as table": the accessible, exact-number companion every chart gets. */
export function TableView({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-xs font-medium text-primary">View as table</summary>
      <div className="mt-2 max-h-60 overflow-y-auto">
        <table className="w-full text-xs">
          <thead>
            <tr>{head.map((h, i) => <th key={h} className={`py-1 font-semibold ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t">
                {r.map((c, j) => <td key={j} className={`py-1 ${j ? 'text-right tabular-nums' : ''}`}>{c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Pill toggle for switching the one measure a chart shows (instead of a second axis). */
export function MeasureToggle<T extends string>({ value, options, onChange, label }: { value: T; options: { key: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border p-0.5 text-xs">
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          onClick={() => onChange(o.key)}
          className={`rounded px-2.5 py-1 font-semibold transition-colors ${value === o.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Nice round axis maximum (1, 2, 2.5, 5 × 10ⁿ) so gridlines land on readable values. */
function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= v) ?? 10) * p;
}

/**
 * Daily bars for one measure (revenue, orders, sign-ups…). Hover a day for its exact value;
 * the first, middle and last dates label the axis.
 */
export function DailyBars({ data, format, label, detail }: {
  data: { date: string; value: number }[];
  format: (n: number) => string;
  label: string;
  /** Extra line in the tooltip (e.g. order count under revenue). */
  detail?: (i: number) => string | undefined;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const top = niceMax(Math.max(...data.map((d) => d.value), 0));
  const W = 720;
  const H = 230;
  const pad = { top: 10, right: 6, bottom: 22, left: 6 };
  const innerH = H - pad.top - pad.bottom;
  const slot = (W - pad.left - pad.right) / Math.max(data.length, 1);
  const barW = Math.max(1.5, Math.min(28, slot - 2)); // 2px surface gap between bars
  const base = pad.top + innerH;
  const h = hover !== null ? data[hover] : undefined;
  const peak = data.reduce((m, d) => (d.value > m.value ? d : m), data[0] ?? { date: '', value: 0 });
  const axisIdx = data.length > 2 ? [0, Math.floor((data.length - 1) / 2), data.length - 1] : data.map((_, i) => i);

  return (
    <div>
      <div className="relative">
        <div className="relative">
        {/* Gridline values sit in HTML so they don't stretch with the SVG. */}
        {[1, 0.5].map((f) => (
          <span key={f} aria-hidden className="pointer-events-none absolute left-1 -translate-y-full text-[10px] tabular-nums text-muted-foreground" style={{ top: `${((pad.top + innerH * (1 - f)) / H) * 100}%` }}>{format(top * f)}</span>
        ))}
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-56 w-full" role="img" aria-label={`${label}, ${data[0]?.date} to ${data.at(-1)?.date}. Highest ${format(peak.value)} on ${peak.date}.`}>
          {[0.5, 1].map((f) => {
            const y = pad.top + innerH * (1 - f);
            return <line key={f} x1={pad.left} x2={W - pad.right} y1={y} y2={y} stroke="var(--border)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />;
          })}
          <line x1={pad.left} x2={W - pad.right} y1={base} y2={base} stroke="var(--border)" vectorEffect="non-scaling-stroke" />
          {data.map((d, i) => {
            const bh = d.value > 0 ? Math.max(2, (d.value / top) * innerH) : 0;
            const x = pad.left + i * slot + (slot - barW) / 2;
            const y = base - bh;
            const r = Math.min(4, barW / 2, bh);
            return (
              <g key={d.date}>
                {bh > 0 && (
                  <path
                    d={`M${x},${base} V${y + r} Q${x},${y} ${x + r},${y} H${x + barW - r} Q${x + barW},${y} ${x + barW},${y + r} V${base} Z`}
                    fill="var(--primary)"
                    opacity={hover === null || hover === i ? 1 : 0.4}
                  />
                )}
                <rect x={pad.left + i * slot} y={pad.top} width={slot} height={innerH} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
              </g>
            );
          })}
        </svg>
        </div>
        <div className="relative mt-0.5 h-4 text-[10px] text-muted-foreground" aria-hidden>
          {axisIdx.map((i) => (
            <span key={i} className="absolute -translate-x-1/2 whitespace-nowrap first:translate-x-0 last:-translate-x-full" style={{ left: `${((pad.left + (i + 0.5) * slot) / W) * 100}%` }}>
              {dayLabel(data[i]!.date)}
            </span>
          ))}
        </div>
        {h && hover !== null && (
          <div
            className="pointer-events-none absolute top-1 z-10 rounded-md border bg-card px-3 py-2 text-xs text-card-foreground shadow-lg"
            style={{ left: `${Math.min(72, Math.max(0, ((hover + 0.5) / data.length) * 100 - 12))}%` }}
          >
            <p className="font-semibold">{dayLabel(h.date, { dateStyle: 'medium' })}</p>
            <p className="tabular-nums">{format(h.value)}</p>
            {detail?.(hover) && <p className="text-muted-foreground">{detail(hover)}</p>}
          </div>
        )}
      </div>
      <TableView head={['Date', label]} rows={data.filter((d) => d.value > 0).map((d) => [d.date, format(d.value)])} />
    </div>
  );
}

/**
 * Ranked horizontal bars (top sellers, categories, statuses…): label, bar and value on one row,
 * so every bar is directly labelled and long names have room. Hover a row for its detail.
 */
export function HBars({ rows, format, label, valueHead }: {
  rows: { key: string; label: string; value: number; detail?: string }[];
  format: (n: number) => string;
  label: string;
  valueHead: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <div>
      <ul className="space-y-2.5" aria-label={label}>
        {rows.map((r) => (
          <li
            key={r.key}
            className="group relative"
            onMouseEnter={() => setHover(r.key)}
            onMouseLeave={() => setHover(null)}
          >
            <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
              <span className="min-w-0 truncate text-foreground" title={r.label}>{r.label}</span>
              <span className="shrink-0 font-semibold tabular-nums text-foreground">{format(r.value)}</span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-opacity"
                style={{ width: `${r.value > 0 ? Math.max(1.5, (r.value / max) * 100) : 0}%`, opacity: hover === null || hover === r.key ? 1 : 0.4 }}
              />
            </div>
            {hover === r.key && r.detail && (
              <div className="pointer-events-none absolute right-0 top-full z-10 mt-1 rounded-md border bg-card px-3 py-1.5 text-xs text-card-foreground shadow-lg">
                {r.detail}
              </div>
            )}
          </li>
        ))}
      </ul>
      <TableView head={['', valueHead]} rows={rows.map((r) => [r.label, format(r.value)])} />
    </div>
  );
}

const SLOT = ['var(--viz-1)', 'var(--viz-2)'];

/**
 * Part-to-whole for two or three parts (e.g. payment methods): one 100% bar split with 2px gaps,
 * plus a legend that names every part with its value and share, so identity is never colour alone.
 */
export function ShareBar({ parts, format, label }: { parts: { key: string; label: string; value: number; count?: number }[]; format: (n: number) => string; label: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const shown = parts.slice(0, SLOT.length);
  return (
    <div>
      <div className="flex h-4 w-full gap-0.5 overflow-hidden rounded" role="img" aria-label={`${label}: ${shown.map((p) => `${p.label} ${Math.round((p.value / total) * 100)}%`).join(', ')}`}>
        {shown.map((p, i) => (
          <div key={p.key} className="h-full first:rounded-l last:rounded-r" style={{ width: `${(p.value / total) * 100}%`, background: SLOT[i] }} title={`${p.label}: ${format(p.value)}`} />
        ))}
      </div>
      <ul className="mt-3 space-y-1.5 text-sm">
        {shown.map((p, i) => (
          <li key={p.key} className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: SLOT[i] }} aria-hidden />
            <span className="flex-1">{p.label}</span>
            <span className="font-semibold tabular-nums">{format(p.value)}</span>
            <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{Math.round((p.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
      <TableView head={['Method', 'Payments', 'Amount']} rows={shown.map((p) => [p.label, p.count ?? '', format(p.value)])} />
    </div>
  );
}
