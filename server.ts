import express from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { config } from './src/server/core/config.ts';
import { getDb } from './src/server/db/pglite.ts';
import authRoutes from './src/server/routes/authRoutes.ts';
import dashboardRoutes from './src/server/routes/dashboardRoutes.ts';
import analyticsRoutes from './src/server/routes/analyticsRoutes.ts';
import databaseRoutes from './src/server/routes/databaseRoutes.ts';
import reportsRoutes from './src/server/routes/reportsRoutes.ts';

const __dirname = import.meta.dirname;

async function startServer() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  let supabaseOrigin = '';
  if (config.supabaseUrl) {
    try {
      supabaseOrigin = new URL(config.supabaseUrl).origin;
    } catch {
      supabaseOrigin = '';
    }
  }
  const connectSources = ["'self'", ...(supabaseOrigin ? [supabaseOrigin] : [])].join(' ');

  // Baseline HTTP security headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-XSS-Protection', '0');
    if (config.nodeEnv === 'production') {
      res.setHeader(
        'Content-Security-Policy',
        `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src ${connectSources}; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`
      );
      if (req.secure) {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      }
    }
    next();
  });

  const globalApiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 180,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many API requests. Please wait a moment and try again.' },
  });
  app.use('/api', globalApiLimiter);

  // Initialize PostgreSQL database (Supabase Postgres when DATABASE_URL is set, otherwise embedded PGlite)
  const pg = await getDb();

  // Health check endpoint (bounded probe so heavy analytics queries cannot stall readiness checks)
  app.get('/api/health', async (_req, res) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const db = await getDb();
      if (db.isClosed) {
        res.status(503).json({ status: 'degraded', database: 'unavailable' });
        return;
      }
      const probe = await Promise.race<'ok' | 'busy'>([
        db.query('SELECT 1').then(() => 'ok' as const),
        new Promise<'busy'>((resolve) => {
          timer = setTimeout(() => resolve('busy'), 3000);
        }),
      ]);
      const dbLabel =
        db.backend === 'supabase' ? 'supabase-postgresql' : 'postgresql-pglite';
      res.json({
        status: 'ok',
        service: 'IntelliBI',
        database: probe === 'busy' ? `${dbLabel} (busy)` : dbLabel,
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'unavailable' });
    } finally {
      if (timer) clearTimeout(timer);
    }
  });

  // Mount REST API routers with tight route-scoped JSON body limits
  app.use('/api/auth', express.json({ limit: '16kb' }), authRoutes);
  app.use('/api/dashboard', express.json({ limit: '64kb' }), dashboardRoutes);
  app.use('/api/analytics', express.json({ limit: '256kb' }), analyticsRoutes);
  app.use('/api/database', express.json({ limit: '768kb' }), databaseRoutes);
  app.use('/api/reports', express.json({ limit: '384kb' }), reportsRoutes);

  // Unknown API route handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Centralized error handler
  app.use(
    (
      err: Error & { status?: number; type?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (err instanceof SyntaxError && err.status === 400 && err.type === 'entity.parse.failed') {
        res.status(400).json({ error: 'Invalid JSON request body.' });
        return;
      }
      if (err.type === 'entity.too.large' || err.status === 413) {
        res.status(413).json({ error: 'Request payload exceeds maximum allowed size.' });
        return;
      }
      console.error('Unhandled API error:', err);
      res.status(500).json({ error: 'An unexpected server error occurred.' });
    }
  );

  // Vite middleware for development or static dist for production
  if (config.nodeEnv !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res, next) => {
      if (!fs.existsSync(indexHtml)) {
        res.status(503).send('Production build not found. Run "npm run build" first.');
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtml, (err) => {
        if (err) next(err);
      });
    });
  }

  const listenHost = process.env.HOST || (config.nodeEnv === 'production' ? '0.0.0.0' : '127.0.0.1');
  const httpServer = app.listen(config.port, listenHost, () => {
    console.log(`IntelliBI full-stack server running on http://${listenHost}:${config.port} (${config.nodeEnv})`);
  });

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${config.port} is already in use. Stop the existing process or set PORT in .env.`);
    } else {
      console.error('Server listen error:', err.message);
    }
    process.exit(1);
  });

  const shutdown = () => {
    const forceTimer = setTimeout(() => {
      httpServer.closeAllConnections?.();
      pg.close().catch(() => {}).finally(() => process.exit(0));
    }, 3000);
    forceTimer.unref();
    httpServer.close(() => {
      clearTimeout(forceTimer);
      pg.close()
        .catch(() => {})
        .finally(() => process.exit(0));
    });
    httpServer.closeIdleConnections?.();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
