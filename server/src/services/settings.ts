import { SETTING_DEFAULTS, type PublicSettings, type SettingKey } from '@shared/settings';
import { prisma } from '../lib/prisma';

/**
 * Public settings with a short in-process cache. The cache is only a read-through
 * optimisation (lost on restart, rebuilt from MySQL) — MySQL is the source of truth.
 */
let cache: { at: number; value: PublicSettings } | null = null;
const TTL_MS = 30_000;

export async function getPublicSettings(): Promise<PublicSettings> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const rows = await prisma.setting.findMany({ where: { isPublic: true } });
  const out = Object.fromEntries(
    Object.entries(SETTING_DEFAULTS)
      .filter(([, d]) => d.public)
      .map(([k, d]) => [k, d.value]),
  ) as Record<string, unknown>;
  for (const row of rows) {
    const def = SETTING_DEFAULTS[row.key as SettingKey];
    if (!def) continue;
    // Merge objects so newly-added sub-fields get defaults.
    out[row.key] =
      def.value && typeof def.value === 'object' && row.value && typeof row.value === 'object'
        ? { ...(def.value as object), ...(row.value as object) }
        : row.value;
  }
  const value = out as unknown as PublicSettings;
  cache = { at: Date.now(), value };
  return value;
}

export function invalidateSettingsCache() {
  cache = null;
}
