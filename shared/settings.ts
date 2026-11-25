/**
 * Store settings keys. Values are edited by admins (settings UI arrives in Phase 5) and
 * stored in the `settings` table. Business details default to EMPTY — never invented.
 * Settings marked `public` are exposed to the storefront via GET /api/settings/public.
 * Secrets (API keys, SMTP passwords) belong in environment variables, never here.
 */
export interface StoreSettings {
  'store.name': string;
  'store.tagline': string;
  'store.logoUrl': string;
  'store.faviconUrl': string;
  'store.announcement': { enabled: boolean; text: string; link: string };
  'contact.email': string;
  'contact.phone': string;
  'contact.whatsapp': string;
  'contact.address': string;
  'contact.businessHours': string;
  'social.links': {
    facebook: string;
    instagram: string;
    x: string;
    linkedin: string;
    youtube: string;
    tiktok: string;
  };
  'developer.credit': string;
  'bank.transfer': {
    enabled: boolean;
    bankName: string;
    accountName: string;
    accountNumber: string;
    instructions: string;
  };
  'seo.defaults': { title: string; description: string; ogImageUrl: string };
  'store.maintenance': { enabled: boolean; message: string };
}

export type SettingKey = keyof StoreSettings;

export const SETTING_DEFAULTS: { [K in SettingKey]: { value: StoreSettings[K]; public: boolean } } = {
  'store.name': { value: 'Sweet Computers and Communications', public: true },
  'store.tagline': { value: '', public: true },
  'store.logoUrl': { value: '', public: true },
  'store.faviconUrl': { value: '', public: true },
  'store.announcement': { value: { enabled: false, text: '', link: '' }, public: true },
  'contact.email': { value: '', public: true },
  'contact.phone': { value: '', public: true },
  'contact.whatsapp': { value: '', public: true },
  'contact.address': { value: '', public: true },
  'contact.businessHours': { value: '', public: true },
  'social.links': {
    value: { facebook: '', instagram: '', x: '', linkedin: '', youtube: '', tiktok: '' },
    public: true,
  },
  'developer.credit': { value: 'X', public: true },
  // Public only so checkout can display them; empty and disabled until an admin fills them in.
  'bank.transfer': {
    value: { enabled: false, bankName: '', accountName: '', accountNumber: '', instructions: '' },
    public: true,
  },
  'seo.defaults': {
    value: { title: 'Sweet Computers and Communications', description: '', ogImageUrl: '' },
    public: true,
  },
  'store.maintenance': { value: { enabled: false, message: '' }, public: true },
};

export type PublicSettings = StoreSettings;
