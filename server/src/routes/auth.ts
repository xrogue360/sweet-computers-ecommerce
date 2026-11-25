import { Router } from 'express';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '@shared/schemas/auth';
import { env, isProd } from '../config/env';
import { prisma } from '../lib/prisma';
import { conflict, HttpError, badRequest } from '../lib/errors';
import { parse } from '../middleware/validate';
import { bodyEmailKey, rateLimit } from '../middleware/rateLimit';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../auth/password';
import { createSession, destroyAllSessions, destroySession, toSessionUser, userWithRole } from '../auth/session';
import { consumeAuthToken, issueAuthToken } from '../auth/tokens';
import { mergeGuestCart } from '../services/cart/cart';
import { notifyStaff } from '../services/engage';
import { audit } from '../services/audit';
import { emailConfigured, getBrand, sendEmail } from '../services/email/mailer';
import {
  passwordChangedEmail,
  passwordResetEmail,
  verificationEmail,
  welcomeEmail,
} from '../services/email/templates';

export const authRouter = Router();

const ipLimiter = (name: string, max: number, windowSeconds = 900) => rateLimit({ name, max, windowSeconds });
const emailLimiter = (name: string, max: number, windowSeconds = 900) =>
  rateLimit({ name, max, windowSeconds, key: bodyEmailKey });

async function sendVerification(user: { id: string; email: string; firstName: string }) {
  const token = await issueAuthToken(user.id, 'EMAIL_VERIFICATION');
  const url = `${env.APP_URL}/verify-email?token=${encodeURIComponent(token)}`;
  return sendEmail(user.email, 'verification', verificationEmail(await getBrand(), user.firstName, url));
}

authRouter.get('/me', (req, res) => {
  res.json({ user: req.user ?? null });
});

/**
 * Registration creates the account but does NOT sign the person in: the email address must be
 * verified first (the link signs them in). In production, sign-up pauses if no email provider is
 * configured, because nobody could ever receive the verification link.
 */
authRouter.post('/register', ipLimiter('register-ip', 10, 3600), async (req, res) => {
  const input = parse(registerSchema, req.body);
  if (isProd && !emailConfigured()) {
    throw new HttpError(503, 'EMAIL_UNAVAILABLE', 'Account sign-up is temporarily unavailable. You can still check out as a guest.');
  }
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing?.emailVerifiedAt) throw conflict('An account with this email already exists. Try signing in or resetting your password.');
  if (existing) {
    // Unverified account already exists (e.g. lost the email): send a fresh link, change nothing else.
    if (existing.isActive) await sendVerification(existing);
    return res.status(201).json({ verificationRequired: true, email: existing.email });
  }

  const user = await prisma.user.create({
    data: {
      email: input.email,
      passwordHash: await hashPassword(input.password),
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone ?? null,
    },
    include: userWithRole,
  });
  const emailStatus = await sendVerification(user);
  await audit(req, 'auth.register', { actorId: user.id, entityType: 'user', entityId: user.id });
  res.status(201).json({ verificationRequired: true, email: user.email, emailStatus });
});

authRouter.post('/login', ipLimiter('login-ip', 30), emailLimiter('login-email', 8), async (req, res) => {
  const input = parse(loginSchema, req.body);
  const user = await prisma.user.findUnique({ where: { email: input.email }, include: userWithRole });
  if (!user) {
    await burnPasswordCheck(input.password);
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');
  }
  const ok = await verifyPassword(input.password, user.passwordHash);
  if (!ok) {
    await audit(req, 'auth.login.failed', { actorId: user.id, entityType: 'user', entityId: user.id });
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');
  }
  if (!user.isActive) throw new HttpError(403, 'ACCOUNT_DISABLED', 'This account has been disabled. Please contact support.');
  if (!user.emailVerifiedAt) {
    // Correct password but unverified: send a fresh link (login is already rate-limited per email).
    await sendVerification(user);
    throw new HttpError(403, 'EMAIL_NOT_VERIFIED', `Please verify your email address first. We’ve sent a new verification link to ${user.email}.`);
  }

  await createSession(req, res, user.id);
  await mergeGuestCart(req, res, user.id);
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  if (user.roleId) await audit(req, 'auth.login.staff', { actorId: user.id, entityType: 'user', entityId: user.id });
  res.json({ user: toSessionUser(user) });
});

authRouter.post('/logout', async (req, res) => {
  await destroySession(req, res);
  res.json({ ok: true });
});

authRouter.post('/verify-email', ipLimiter('verify-ip', 30), async (req, res) => {
  const { token } = parse(verifyEmailSchema, req.body);
  const userId = await consumeAuthToken(token, 'EMAIL_VERIFICATION');
  if (!userId) throw badRequest('This verification link is invalid or has expired. Sign in to get a new one.');
  const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!before.isActive) throw new HttpError(403, 'ACCOUNT_DISABLED', 'This account has been disabled. Please contact support.');
  const user = await prisma.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date(), lastLoginAt: new Date() }, include: userWithRole });
  // The link proves ownership of the mailbox, so it also signs the customer in.
  await createSession(req, res, user.id);
  await mergeGuestCart(req, res, user.id);
  await audit(req, 'auth.email.verified', { actorId: user.id, entityType: 'user', entityId: user.id });
  if (!before.emailVerifiedAt) {
    await sendEmail(user.email, 'welcome', welcomeEmail(await getBrand(), user.firstName));
    if (!user.roleId) await notifyStaff('new_customer', 'New customer account', `${user.firstName} ${user.lastName} verified their account.`, `/admin/customers?q=${encodeURIComponent(user.email)}`);
  }
  res.json({ ok: true, user: toSessionUser(user) });
});

/** Resend a verification link by email. Same response whether or not the account exists. */
authRouter.post('/resend-verification', ipLimiter('resend-verify', 10, 3600), emailLimiter('resend-verify-email', 3, 3600), async (req, res) => {
  const { email } = parse(forgotPasswordSchema, req.body);
  const user = await prisma.user.findUnique({ where: { email } });
  if (user && user.isActive && !user.emailVerifiedAt) await sendVerification(user);
  res.json({ ok: true, message: 'If that email needs verifying, we’ve sent a new link.' });
});

/** Always responds the same way so it can't be used to discover registered emails. */
authRouter.post('/forgot-password', ipLimiter('forgot-ip', 10), emailLimiter('forgot-email', 3, 3600), async (req, res) => {
  const { email } = parse(forgotPasswordSchema, req.body);
  const user = await prisma.user.findUnique({ where: { email } });
  if (user && user.isActive) {
    const token = await issueAuthToken(user.id, 'PASSWORD_RESET');
    const url = `${env.APP_URL}/reset-password?token=${encodeURIComponent(token)}`;
    await sendEmail(user.email, 'password_reset', passwordResetEmail(await getBrand(), user.firstName, url));
    await audit(req, 'auth.password.reset_requested', { actorId: user.id, entityType: 'user', entityId: user.id });
  }
  res.json({ ok: true, message: 'If an account exists for that email, we have sent a reset link.' });
});

authRouter.post('/reset-password', ipLimiter('reset-ip', 10), async (req, res) => {
  const input = parse(resetPasswordSchema, req.body);
  const userId = await consumeAuthToken(input.token, 'PASSWORD_RESET');
  if (!userId) throw badRequest('This reset link is invalid or has expired. Please request a new one.');
  const user = await prisma.user.update({
    where: { id: userId },
    // Receiving the reset email proves mailbox ownership, so mark the email verified.
    data: { passwordHash: await hashPassword(input.password), emailVerifiedAt: new Date() },
  });
  await destroyAllSessions(user.id);
  await sendEmail(user.email, 'password_changed', passwordChangedEmail(await getBrand(), user.firstName));
  await audit(req, 'auth.password.reset', { actorId: user.id, entityType: 'user', entityId: user.id });
  res.json({ ok: true });
});
