import { AppError, EmailTokenModel, existsMail, hashPassword, randomToken, resetMail, SessionModel, serverInsert, SettingsModel, sha256, startAccountDeletion, UserModel, uuid, verifyMail, verifyPassword, type Services, type UserRecord } from '@recall/core';
import { changePasswordSchema, DEFAULT_SETTINGS, deleteAccountSchema, forgotSchema, resetSchema, signInSchema, signUpSchema, tokenSchema, type SessionResponse, type SessionUser } from '@recall/shared';
import { Router, type RequestHandler, type Response } from 'express';
import { jwtVerify, SignJWT } from 'jose';
import { csrf, hit, HOUR, limitIp, MINUTE, parse } from './http.js';

const ACCESS_MS = 10 * MINUTE, REFRESH_MS = 60 * 24 * HOUR, GRACE_MS = 30_000;
export const COOKIE = 'recall_session';

export const publicUser = (u: UserRecord): SessionUser => ({ id: u._id, email: u.email, createdAt: u.createdAt, emailDeliverable: u.emailStatus === 'ok' });

export function requireAuth(s: Services): RequestHandler {
  const key = new TextEncoder().encode(s.env.ACCESS_TOKEN_SECRET);
  return async (req, _res, next) => {
    const no = () => new AppError(401, 'signed_out', 'Sign in to continue.');
    const token = /^Bearer (.+)$/.exec(req.get('authorization') ?? '')?.[1];
    if (!token) throw no();
    const sub = await jwtVerify(token, key, { algorithms: ['HS256'], issuer: 'recall' }).then((r) => r.payload.sub, () => null);
    // The lookup makes a deleted account stop working at once, not when its token runs out.
    if (!sub || !(await UserModel.exists({ _id: sub, deletingAt: null }))) throw no();
    req.userId = sub;
    next();
  };
}

export function authRoutes(s: Services): Router {
  const r = Router();
  const key = new TextEncoder().encode(s.env.ACCESS_TOKEN_SECRET);
  const auth = requireAuth(s);
  const cookie = { httpOnly: true, secure: s.env.production, sameSite: 'strict' as const, path: '/api/auth' };
  const dummy = hashPassword('a password nobody has');

  async function open(res: Response, user: UserRecord, family: string = uuid()): Promise<SessionResponse> {
    const token = randomToken(), now = Date.now();
    await SessionModel.create({ _id: uuid(), userId: user._id, family, tokenHash: sha256(token), replacedAt: null, revokedAt: null, createdAt: now, expiresAt: new Date(now + REFRESH_MS) });
    res.cookie(COOKIE, token, { ...cookie, maxAge: REFRESH_MS });
    const accessToken = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(user._id).setIssuer('recall').setIssuedAt().setExpirationTime(Math.floor((now + ACCESS_MS) / 1000)).sign(key);
    return { accessToken, expiresAt: now + ACCESS_MS, user: publicUser(user) };
  }
  async function mailToken(user: UserRecord, purpose: 'verify' | 'reset', passwordHash: string | null = null) {
    const token = randomToken();
    await EmailTokenModel.create({ _id: sha256(token), userId: user._id, purpose, passwordHash, expiresAt: new Date(Date.now() + (purpose === 'verify' ? 24 * HOUR : HOUR)) });
    await s.mailer.send(purpose === 'verify' ? verifyMail(user.email, `${s.env.WEB_ORIGIN}/verify-email?token=${token}`) : resetMail(user.email, `${s.env.WEB_ORIGIN}/reset-password?token=${token}`));
  }
  async function useToken(token: string, purpose: 'verify' | 'reset') {
    const t = await EmailTokenModel.findOneAndDelete({ _id: sha256(token), purpose, expiresAt: { $gt: new Date() } }).lean();
    const user = t && await UserModel.findOne({ _id: t.userId, deletingAt: null }).lean();
    if (!t || !user) throw new AppError(400, 'link_expired', 'This link has expired or was already used.');
    return { t, user };
  }

  r.post('/signup', csrf(s), limitIp('signup', 20, HOUR), async (req, res) => {
    const b = parse(signUpSchema, req.body);
    await hit('signup-email', b.email, 5, HOUR);
    const passwordHash = await hashPassword(b.password);
    let user = await UserModel.findOne({ email: b.email }).lean();
    if (!user) {
      const id = uuid(), now = Date.now();
      try {
        await UserModel.create({ _id: id, email: b.email, passwordHash, verifiedAt: null, createdAt: now });
        await serverInsert('settings', id, [{ _id: id, ...DEFAULT_SETTINGS, timezone: b.timezone, reminderAt: null }]);
      } catch (e) { if ((e as { code?: number }).code !== 11000) throw e; }
      user = await UserModel.findOne({ email: b.email }).lean();
    }
    // The reply is the same either way. Only the owner of the address learns which it was.
    if (user && !user.deletingAt) { if (user.verifiedAt) await s.mailer.send(existsMail(user.email, `${s.env.WEB_ORIGIN}/sign-in`)); else await mailToken(user, 'verify', passwordHash); }
    res.status(202).json({ ok: true });
  });

  r.post('/verify', csrf(s), limitIp('verify', 30), async (req, res) => {
    const { t, user } = await useToken(parse(tokenSchema, req.body).token, 'verify');
    // The password belongs to whoever's sign-up sent this link, so nobody else's earlier attempt can keep a password on the account.
    const next = await UserModel.findOneAndUpdate({ _id: user._id }, { $set: { verifiedAt: user.verifiedAt ?? Date.now(), ...(t.passwordHash && !user.verifiedAt ? { passwordHash: t.passwordHash } : {}) } }, { returnDocument: 'after' }).lean();
    await EmailTokenModel.deleteMany({ userId: user._id, purpose: 'verify' });
    res.json(await open(res, next!));
  });

  r.post('/signin', csrf(s), limitIp('signin', 60), async (req, res) => {
    const b = parse(signInSchema, req.body);
    await hit('signin-email', b.email, 10, 15 * MINUTE);
    const user = await UserModel.findOne({ email: b.email, deletingAt: null }).lean();
    const ok = await verifyPassword(b.password, user?.passwordHash ?? await dummy);
    if (!user || !ok) throw new AppError(401, 'bad_credentials', 'That email and password do not match.');
    if (!user.verifiedAt) {
      await hit('resend', b.email, 3, HOUR).then(() => mailToken(user, 'verify', user.passwordHash), () => undefined);
      throw new AppError(403, 'unverified', 'Confirm your email first. We have sent you a new link.');
    }
    res.json(await open(res, user));
  });

  r.post('/refresh', csrf(s), async (req, res) => {
    const token = (req.cookies as Record<string, string>)[COOKIE];
    const out = () => { res.clearCookie(COOKIE, cookie); return new AppError(401, 'signed_out', 'Sign in to continue.'); };
    if (!token) throw out();
    const now = Date.now();
    const old = await SessionModel.findOne({ tokenHash: sha256(token), revokedAt: null, expiresAt: { $gt: new Date(now) } }).lean();
    if (!old) throw out();
    if (old.replacedAt !== null && now - old.replacedAt > GRACE_MS) {
      // A token from the past means that it was copied. Everyone using this sign-in has to sign in again.
      await SessionModel.updateMany({ family: old.family }, { $set: { revokedAt: now } });
      s.log.warn({ userId: old.userId, requestId: req.id }, 'refresh token reuse');
      throw out();
    }
    const user = await UserModel.findOne({ _id: old.userId, deletingAt: null }).lean();
    if (!user) throw out();
    await SessionModel.updateOne({ _id: old._id, replacedAt: null }, { $set: { replacedAt: now } });
    res.json(await open(res, user, old.family));
  });

  r.post('/signout', csrf(s), async (req, res) => {
    const token = (req.cookies as Record<string, string>)[COOKIE];
    const session = token ? await SessionModel.findOne({ tokenHash: sha256(token) }).lean() : null;
    if (session) await SessionModel.updateMany({ family: session.family }, { $set: { revokedAt: Date.now() } });
    res.clearCookie(COOKIE, cookie).status(204).end();
  });

  r.post('/forgot', csrf(s), limitIp('forgot', 20, HOUR), async (req, res) => {
    const { email } = parse(forgotSchema, req.body);
    await hit('forgot-email', email, 4, HOUR);
    const user = await UserModel.findOne({ email, deletingAt: null }).lean();
    if (user) await mailToken(user, 'reset');
    res.status(202).json({ ok: true });
  });
  r.post('/reset', csrf(s), limitIp('reset', 30), async (req, res) => {
    const b = parse(resetSchema, req.body);
    const { user } = await useToken(b.token, 'reset');
    const next = await UserModel.findOneAndUpdate({ _id: user._id }, { $set: { passwordHash: await hashPassword(b.password), verifiedAt: user.verifiedAt ?? Date.now() } }, { returnDocument: 'after' }).lean();
    await Promise.all([SessionModel.updateMany({ userId: user._id }, { $set: { revokedAt: Date.now() } }), EmailTokenModel.deleteMany({ userId: user._id })]);
    res.json(await open(res, next!));
  });

  const checkPassword = async (userId: string, password: string) => {
    await hit('password', userId, 10, 15 * MINUTE);
    const user = await UserModel.findById(userId).lean();
    if (!user || !(await verifyPassword(password, user.passwordHash))) throw new AppError(403, 'bad_password', 'That password is not right.', {});
    return user;
  };
  r.post('/password', csrf(s), auth, async (req, res) => {
    const b = parse(changePasswordSchema, req.body);
    const user = await checkPassword(req.userId, b.current);
    await UserModel.updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(b.password) } });
    await SessionModel.updateMany({ userId: user._id }, { $set: { revokedAt: Date.now() } });
    res.json(await open(res, user));
  });
  r.post('/delete-account', csrf(s), auth, async (req, res) => {
    const user = await checkPassword(req.userId, parse(deleteAccountSchema, req.body).password);
    await UserModel.updateOne({ _id: user._id }, { $set: { deletingAt: Date.now() } });
    // Reminders stop now, even if the rest takes a moment.
    await SettingsModel.updateOne({ userId: user._id }, { $set: { reminderAt: null } });
    await SessionModel.updateMany({ userId: user._id }, { $set: { revokedAt: Date.now() } });
    try { await startAccountDeletion(s, user._id); } catch (e) { await UserModel.updateOne({ _id: user._id }, { $set: { deletingAt: null } }); throw e; }
    res.clearCookie(COOKIE, cookie).status(202).json({ ok: true });
  });
  return r;
}
