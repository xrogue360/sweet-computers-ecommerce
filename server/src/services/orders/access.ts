import crypto from 'node:crypto';
import type { Request } from 'express';
import { env } from '../../config/env';

/**
 * Guests have no account, so their order page is opened with an unguessable token derived
 * from the order number (HMAC with SESSION_SECRET). Nothing extra is stored, and the token
 * can't be forged without the server secret.
 */
export function orderAccessToken(orderNumber: string): string {
  return crypto.createHmac('sha256', env.SESSION_SECRET).update(`order:${orderNumber}`).digest('base64url').slice(0, 32);
}

export function validOrderToken(orderNumber: string, token: unknown): boolean {
  if (typeof token !== 'string' || token.length !== 32) return false;
  const a = Buffer.from(orderAccessToken(orderNumber));
  const b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const orderLink = (orderNumber: string) => `${env.APP_URL}/order/${orderNumber}?t=${orderAccessToken(orderNumber)}`;

/** The signed-in owner, or anyone holding the order's access token, may view and act on it. */
export function canAccessOrder(req: Request, order: { orderNumber: string; userId: string | null }, token: unknown): boolean {
  if (req.user && order.userId === req.user.id) return true;
  return validOrderToken(order.orderNumber, token);
}
