import crypto from 'node:crypto';
import { env, paystackMode } from '../../config/env';
import { HttpError } from '../../lib/errors';

/**
 * Minimal Paystack client (https://paystack.com/docs/api/). Uses the redirect checkout:
 * we initialise a transaction server-side, send the customer to Paystack's hosted page, and
 * confirm the payment server-side (verify API + signed webhook). The browser is never trusted
 * to say a payment succeeded.
 *
 * Paystack amounts are in kobo (₦1 = 100 kobo).
 */
const BASE = 'https://api.paystack.co';

export interface PaystackTransaction {
  id: number;
  status: 'success' | 'failed' | 'abandoned' | 'ongoing' | 'pending' | 'processing' | 'queued' | 'reversed' | string;
  reference: string;
  amount: number;
  currency: string;
  channel: string | null;
  paid_at: string | null;
  gateway_response?: string | null;
}

function requireKey() {
  if (paystackMode() === 'unconfigured') {
    throw new HttpError(503, 'PAYSTACK_UNCONFIGURED', 'Card payment isn’t available right now. Please choose bank transfer or try again later.');
  }
  return env.PAYSTACK_SECRET_KEY;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = requireKey();
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new HttpError(502, 'PAYSTACK_UNREACHABLE', 'We couldn’t reach Paystack. Your order is saved — please try paying again in a moment.');
  }
  const body = (await res.json().catch(() => null)) as { status?: boolean; message?: string; data?: T } | null;
  if (!res.ok || !body?.status) {
    throw new HttpError(502, 'PAYSTACK_ERROR', `Paystack couldn’t process the request${body?.message ? `: ${body.message}` : ''}. Your order is saved — please try again.`);
  }
  return body.data as T;
}

export function toKobo(amount: string | { toString(): string }): number {
  const [naira, kobo = ''] = amount.toString().split('.');
  return Number(naira) * 100 + Number((kobo + '00').slice(0, 2));
}

export async function initializeTransaction(input: {
  email: string;
  amountKobo: number;
  reference: string;
  callbackUrl: string;
  metadata: Record<string, unknown>;
}) {
  return call<{ authorization_url: string; access_code: string; reference: string }>('/transaction/initialize', {
    method: 'POST',
    body: JSON.stringify({
      email: input.email,
      amount: input.amountKobo,
      currency: 'NGN',
      reference: input.reference,
      callback_url: input.callbackUrl,
      metadata: input.metadata,
    }),
  });
}

export async function verifyTransaction(reference: string) {
  return call<PaystackTransaction>(`/transaction/verify/${encodeURIComponent(reference)}`);
}

/**
 * Webhook signature: HMAC-SHA512 of the raw request body using the secret key, sent in
 * `x-paystack-signature`. PAYSTACK_WEBHOOK_SECRET may override the key if ever needed.
 */
export function validWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean {
  const key = env.PAYSTACK_WEBHOOK_SECRET || env.PAYSTACK_SECRET_KEY;
  if (!key || !signature) return false;
  const expected = crypto.createHmac('sha512', key).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
