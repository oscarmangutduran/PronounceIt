import type { Request, Response, NextFunction } from 'express';

let appInstance: any = null;

async function getApp() {
  if (appInstance) {
    return appInstance;
  }

  const { default: express } = await import('express');
  const { default: cors } = await import('cors');
  const { default: dotenv } = await import('dotenv');
  dotenv.config();

  const { initDb } = await import('../server/src/db.js');
  try {
    await initDb();
  } catch (e) {
    console.warn('DB init warning:', e);
  }

  const { default: authRoutes } = await import('../server/src/routes/auth.js');
  const { default: wordsRoutes } = await import('../server/src/routes/words.js');
  const { default: testsRoutes } = await import('../server/src/routes/tests.js');
  const { default: discordRoutes } = await import('../server/src/routes/discord.js');
  const { default: notionRoutes } = await import('../server/src/routes/notion.js');
  const { default: updatesRoutes } = await import('../server/src/routes/updates.js');
  const { default: otaRoutes } = await import('../server/src/routes/ota.js');

  const app = express();

  const allowedOrigins = new Set([
    ...(process.env.CLIENT_ORIGIN || '')
      .split(',')
      .map((o) => o.trim())
      .filter((o) => o && o !== '*'),
    'https://pronounceit-sand.vercel.app',
  ]);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (
          process.env.NODE_ENV !== 'production' &&
          (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:'))
        ) {
          return callback(null, true);
        }
        if (allowedOrigins.has(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origen CORS no permitido: ${origin}`));
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '10mb' }));

  // Health check
  app.get(['/api/health', '/health'], (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'PronounceIt Backend Service on Vercel',
      timestamp: new Date().toISOString(),
    });
  });

  // Root API endpoints
  app.get(['/', '/api'], (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'PronounceIt Backend Service on Vercel',
      timestamp: new Date().toISOString(),
    });
  });

  // Mount Routes on both /api/* and /* so it matches regardless of rewrite
  app.use('/api/auth', authRoutes as any);
  app.use('/auth', authRoutes as any);
  app.use('/api/words', wordsRoutes as any);
  app.use('/words', wordsRoutes as any);
  app.use('/api/tests', testsRoutes as any);
  app.use('/tests', testsRoutes as any);
  app.use('/api/discord', discordRoutes as any);
  app.use('/discord', discordRoutes as any);
  app.use('/api/notion', notionRoutes as any);
  app.use('/notion', notionRoutes as any);
  app.use('/api/updates', updatesRoutes as any);
  app.use('/updates', updatesRoutes as any);
  app.use('/api/ota', otaRoutes as any);
  app.use('/ota', otaRoutes as any);

  // Error handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Server Error:', err);
    const isProd = process.env.NODE_ENV === 'production';
    res.status(500).json({
      error: 'Internal Server Error',
      ...(isProd ? {} : { message: err.message }),
    });
  });

  appInstance = app;
  return appInstance;
}

export default async function handler(req: any, res: any) {
  // If Vercel rewrote the path, restore original path so Express routes match
  const matchedPath = req.headers?.['x-matched-path'];
  if (matchedPath && typeof matchedPath === 'string' && req.url !== matchedPath) {
    req.url = matchedPath;
  }

  const app = await getApp();
  return app(req, res);
}
