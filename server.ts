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
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Baseline HTTP security headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-XSS-Protection', '0');
    if (
      config.nodeEnv === 'production' &&
      (req.secure || req.headers['x-forwarded-proto'] === 'https')
    ) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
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

  // Initialize embedded PostgreSQL database before serving requests
  const pg = await getDb();

  // Health check endpoint
  app.get('/api/health', async (_req, res) => {
    try {
      const db = await getDb();
      await db.query('SELECT 1');
      res.json({
        status: 'ok',
        service: 'IntelliBI',
        database: 'postgresql-pglite',
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'unavailable' });
    }
  });

  // Mount REST API routers
  app.use('/api/auth', authRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/database', databaseRoutes);
  app.use('/api/reports', reportsRoutes);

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
      console.error('Unhandled API error:', err);
      res.status(500).json({ error: 'An unexpected server error occurred.' });
    }
  );

  // Vite middleware for development or static dist for production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req, res, next) => {
      if (!fs.existsSync(indexHtml)) {
        res.status(503).send('Production build not found. Run "npm run build" first.');
        return;
      }
      res.sendFile(indexHtml, (err) => {
        if (err) next(err);
      });
    });
  }

  const httpServer = app.listen(config.port, '0.0.0.0', () => {
    console.log(`IntelliBI full-stack server running on http://0.0.0.0:${config.port}`);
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
    httpServer.close(() => {
      pg.close()
        .catch(() => {})
        .finally(() => process.exit(0));
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
