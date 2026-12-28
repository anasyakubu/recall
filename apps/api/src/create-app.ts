import { AppError, connectDb, LocalStorage, unsubscribeEmail, uuid, type Services } from '@recall/core';
import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
// Vercel type-checks with its own module settings, where helmet's default export is not callable. Its parts are.
import { contentSecurityPolicy, crossOriginOpenerPolicy, crossOriginResourcePolicy, originAgentCluster, referrerPolicy, strictTransportSecurity, xContentTypeOptions, xDnsPrefetchControl, xFrameOptions, xPermittedCrossDomainPolicies } from 'helmet';
import { z } from 'zod';
import { authRoutes, publicUser, requireAuth } from './auth.js';
import { errorHandler, limitIp, parse } from './http.js';
import { localStorageRoutes } from './routes/local-storage.js';
import { materialRoutes } from './routes/materials.js';
import { studyRoutes } from './routes/study.js';
import { UserModel } from '@recall/core';

export function createApp(s: Services, app: Express = express()): Express {
  app.set('trust proxy', s.env.production ? true : 'loopback');
  app.disable('x-powered-by');
  app.set('etag', false);

  app.use((req, res, next) => {
    req.id = uuid();
    res.setHeader('X-Request-Id', req.id);
    res.setHeader('Cache-Control', 'no-store');
    const started = performance.now();
    // Only the path is logged: query strings can carry tokens.
    const path = req.path.replace(/^(\/api\/local-storage\/).+/, '$1:token');
    res.on('finish', () => { s.log.info({ requestId: req.id, method: req.method, path, status: res.statusCode, ms: Math.round(performance.now() - started), userId: req.userId }, 'request'); });
    next();
  });
  app.use(
    contentSecurityPolicy({ useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] } }),
    crossOriginOpenerPolicy(), crossOriginResourcePolicy({ policy: 'same-origin' }), originAgentCluster(), referrerPolicy({ policy: 'no-referrer' }), strictTransportSecurity(),
    xContentTypeOptions(), xDnsPrefetchControl(), xFrameOptions({ action: 'deny' }), xPermittedCrossDomainPolicies(),
  );
  app.use(async (_req, _res, next) => { await connectDb(s.env.MONGODB_URI, s.env.MONGODB_DB); next(); });

  if (s.storage instanceof LocalStorage && !s.env.production) app.use('/api/local-storage', localStorageRoutes(s.storage));

  app.use('/api/sync/push', express.json({ limit: '4mb' }));
  app.use('/api/materials/paste', express.json({ limit: '3mb' }));
  app.use(express.json({ limit: '300kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => { res.json({ ok: true }); });
  // Mail clients call this without cookies or scripts, so the signed token is the only check.
  app.post('/api/reminders/unsubscribe', limitIp('unsubscribe', 60), async (req, res) => {
    const { token } = parse(z.object({ token: z.string().max(1000) }), { token: req.query.token ?? (req.body as { token?: unknown } | undefined)?.token });
    if (!(await unsubscribeEmail(s, token))) throw new AppError(400, 'bad_link', 'This link is not valid. You can turn reminders off in Settings.');
    res.json({ ok: true });
  });
  app.use('/api/auth', authRoutes(s));

  const api = express.Router();
  api.use(requireAuth(s));
  api.get('/me', async (req, res) => { res.json({ user: publicUser((await UserModel.findById(req.userId).lean())!) }); });
  api.use('/materials', materialRoutes(s));
  api.use(studyRoutes(s));
  app.use('/api', api);

  app.use((_req, _res, next) => { next(new AppError(404, 'not_found', 'There is nothing at this address.')); });
  app.use(errorHandler(s));
  return app;
}
