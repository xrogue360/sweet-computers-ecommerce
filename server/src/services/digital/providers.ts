/**
 * Digital delivery — pluggable licence providers.
 *
 * After a payment is VERIFIED (Phase 4), the order service calls `issueEntitlements(orderId)`,
 * which creates a DigitalEntitlement per digital line and asks the product's provider to issue
 * it. Nothing here invents licence keys or licensing rules.
 *
 *  - `manual`   : staff fulfil by hand (e.g. email a key bought from a vendor). Entitlement stays
 *                 PENDING until staff mark it issued.
 *  - `sweettime`: integration point for the EXISTING SweetTime Attendance & Time Management
 *                 licensing system. It is intentionally NOT implemented: its API, credentials and
 *                 licence rules must come from that system's owners. Until then it reports
 *                 "not configured" and entitlements stay PENDING for manual handling.
 *
 * To connect SweetTime: implement `issue()` to call its licensing API (base URL + key from env
 * vars such as SWEETTIME_LICENSE_API_URL / SWEETTIME_LICENSE_API_KEY), return the licence key or
 * activation reference, and set `configured()` to check those env vars.
 */
export interface LicenseRequest {
  entitlementId: string;
  productSku: string;
  quantity: number;
  customer: { email: string; name: string };
  orderNumber: string;
}

export type LicenseResult =
  | { status: 'issued'; licenseKey?: string; downloadUrl?: string; externalRef?: string }
  | { status: 'pending'; reason: string };

export interface LicenseProvider {
  key: string;
  label: string;
  configured(): boolean;
  issue(req: LicenseRequest): Promise<LicenseResult>;
}

const manual: LicenseProvider = {
  key: 'manual',
  label: 'Manual fulfilment by staff',
  configured: () => true,
  issue: async () => ({ status: 'pending', reason: 'Awaiting manual fulfilment by staff.' }),
};

const sweettime: LicenseProvider = {
  key: 'sweettime',
  label: 'SweetTime licensing (integration pending)',
  configured: () => false,
  issue: async () => ({
    status: 'pending',
    reason: 'SweetTime licensing integration is not configured yet; staff will issue the licence manually.',
  }),
};

export const LICENSE_PROVIDERS: Record<string, LicenseProvider> = { manual, sweettime };

export function providerFor(key: string | null | undefined): LicenseProvider {
  return (key && LICENSE_PROVIDERS[key]) || manual;
}

export function listProviders() {
  return Object.values(LICENSE_PROVIDERS).map((p) => ({ key: p.key, label: p.label, configured: p.configured() }));
}
