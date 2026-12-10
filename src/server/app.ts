import express from 'express';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { coreRouter } from './routes-core.ts';
import { bulkRouter } from './routes-bulk.ts';
import { academicRouter } from './routes-academic.ts';
import { governanceRouter } from './routes-governance.ts';
import { APP_VERSION } from '../shared/academic.ts';

let cachedApp: express.Express | null = null;

/**
 * Creates a reusable Express application compatible with both:
 * 1. Persistent Node.js server (server.ts — AI Studio / Cloud Run / VPS)
 * 2. Vercel Serverless Functions (api/index.ts)
 */
export function createExpressApp(): express.Express {
  if (cachedApp) return cachedApp;

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    next();
  });

  app.use(express.json({ limit: '12mb' }));
  app.use(express.urlencoded({ extended: true, limit: '12mb' }));

  // Prevent browser, CDN, proxy, or service worker caching of sensitive academic API payloads
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  // Basic same-origin CSRF guard for cookie-authenticated state-changing requests
  app.use('/api', (req, res, next) => {
    const method = req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();
    const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));
    const hasCookie = Boolean(req.headers.cookie?.includes('pqps_session='));
    if (hasCookie && !hasBearer) {
      const origin = req.headers.origin;
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      if (origin && host) {
        try {
          const originHost = new URL(String(origin)).host;
          if (originHost !== String(host)) {
            return res.status(403).json({ error: 'Permintaan lintas domain (CSRF) ditolak.' });
          }
        } catch {
          return res.status(403).json({ error: 'Origin permintaan tidak valid.' });
        }
      }
    }
    next();
  });

  // Lightweight health endpoint for Vercel & uptime probes
  app.get('/api/health', async (_req, res) => {
    try {
      await db.execute(sql`SELECT 1`);
      res.json({
        ok: true,
        status: 'ok',
        version: APP_VERSION,
        runtime: process.env.VERCEL === '1' ? 'vercel-serverless' : 'node-server',
        realtimeMode:
          process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
            ? 'supabase'
            : process.env.VERCEL === '1'
              ? 'polling'
              : 'websocket',
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({ ok: false, error: 'Database tidak dapat dijangkau.' });
    }
  });

  // Mount API routes
  app.use('/api', coreRouter);
  app.use('/api', bulkRouter);
  app.use('/api', academicRouter);
  app.use('/api', governanceRouter);

  // API 404 handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  cachedApp = app;
  return app;
}
