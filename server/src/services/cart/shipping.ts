import { Prisma } from '@prisma/client';
import type { ShippingOptionDTO } from '@shared/cart';
import { prisma } from '../../lib/prisma';

/**
 * Delivery quotes from admin-configured zones/rates only — no fictional rates. If no zone
 * covers the destination, delivery is simply not offered there (pickup may still be).
 * Rate precedence: zone rate for state+city → zone rate for state (city null) → zone base fee
 * when the state is listed in the zone. The cheapest matching active zone wins.
 */

function zoneStates(json: Prisma.JsonValue): string[] {
  return Array.isArray(json) ? json.filter((s): s is string => typeof s === 'string') : [];
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

export async function deliveryOption(state: string, city: string | undefined, subtotalAfterDiscount: Prisma.Decimal): Promise<ShippingOptionDTO | null> {
  const zones = await prisma.deliveryZone.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: 'asc' },
    include: { rates: { where: { isActive: true } } },
  });
  const candidates: { zone: (typeof zones)[number]; fee: Prisma.Decimal; min: number | null; max: number | null }[] = [];
  for (const zone of zones) {
    const stateRates = zone.rates.filter((r) => norm(r.state) === norm(state));
    const cityRate = city ? stateRates.find((r) => r.city && norm(r.city) === norm(city)) : undefined;
    const stateRate = stateRates.find((r) => !r.city);
    const rate = cityRate ?? stateRate;
    if (rate) {
      candidates.push({ zone, fee: rate.fee, min: rate.estimatedDaysMin ?? zone.estimatedDaysMin, max: rate.estimatedDaysMax ?? zone.estimatedDaysMax });
    } else if (zoneStates(zone.states).some((s) => norm(s) === norm(state))) {
      candidates.push({ zone, fee: zone.baseFee, min: zone.estimatedDaysMin, max: zone.estimatedDaysMax });
    }
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => a.fee.comparedTo(b.fee));
  const best = candidates[0]!;
  const freeApplied = Boolean(best.zone.freeShippingThreshold && subtotalAfterDiscount.gte(best.zone.freeShippingThreshold));
  return {
    method: 'DELIVERY',
    id: best.zone.id,
    label: `Delivery to ${city ? `${city}, ` : ''}${state}`,
    fee: freeApplied ? '0.00' : best.fee.toFixed(2),
    freeApplied,
    etaDays: best.min !== null && best.max !== null ? { min: best.min, max: best.max } : null,
    details: best.zone.freeShippingThreshold && !freeApplied
      ? `Free delivery on orders from ₦${best.zone.freeShippingThreshold.toNumber().toLocaleString('en-NG')}`
      : null,
  };
}

export async function pickupOption(pickupLocationId: string): Promise<ShippingOptionDTO | null> {
  const p = await prisma.pickupLocation.findFirst({ where: { id: pickupLocationId, isActive: true } });
  if (!p) return null;
  return {
    method: 'PICKUP',
    id: p.id,
    label: `Pickup: ${p.name}`,
    fee: '0.00',
    freeApplied: false,
    etaDays: null,
    details: [p.address, p.city, p.state].filter(Boolean).join(', ') + (p.openingHours ? ` · ${p.openingHours}` : ''),
  };
}

export const DIGITAL_OPTION: ShippingOptionDTO = {
  method: 'DIGITAL',
  id: 'digital',
  label: 'Digital delivery after payment is verified',
  fee: '0.00',
  freeApplied: false,
  etaDays: null,
  details: null,
};

/** States any active zone can deliver to (for the checkout state picker hint). */
export async function deliverableStates(): Promise<string[]> {
  const zones = await prisma.deliveryZone.findMany({ where: { isActive: true }, include: { rates: { where: { isActive: true }, select: { state: true } } } });
  const set = new Set<string>();
  for (const z of zones) {
    zoneStates(z.states).forEach((s) => set.add(s));
    z.rates.forEach((r) => set.add(r.state));
  }
  return [...set].sort();
}
