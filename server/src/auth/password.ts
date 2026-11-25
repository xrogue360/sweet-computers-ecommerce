import bcrypt from 'bcryptjs';
import { isTest } from '../config/env';

// bcryptjs is pure JS — no native build step, which suits shared hosting.
const ROUNDS = isTest ? 4 : 12;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, ROUNDS);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/** Pre-computed hash used to equalise timing when an email isn't registered. */
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-real-password', ROUNDS);
export async function burnPasswordCheck(plain: string): Promise<void> {
  await bcrypt.compare(plain, DUMMY_HASH);
}
