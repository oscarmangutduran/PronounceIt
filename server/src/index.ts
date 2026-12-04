import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import authRoutes from './routes/auth.js';
import wordsRoutes from './routes/words.js';
import testsRoutes from './routes/tests.js';
import discordRoutes from './routes/discord.js';
import updatesRoutes from './routes/updates.js';
import notionRoutes from './routes/notion.js';
import otaRoutes from './routes/ota.js';
import { initDb } from './db.js';
import { createDiscordBot } from './discordBot.js';
import { checkAndNotifyVersionUpdate } from './services/updateNotifierService.js';
import { initMonthlyScheduler } from './services/monthlyScheduler.js';

const app = express();
const PORT = process.env.PORT || 5000;

const ALLOWED_ORIGINS = new Set(
  [
    ...(process.env.CLIENT_ORIGIN || '')
      .split(',')
      .map((o) => o.trim())
      .filter((o) => o && o !== '*'),
    'https://pronounceit-sand.vercel.app',
  ]
);

app.use(
  cors({
    origin: (origin, callback) => {
      // Permitir apps móviles nativas / curl sin cabecera Origin
      if (!origin) return callback(null, true);
      // Permitir localhost solo fuera de producción
      if (
        process.env.NODE_ENV !== 'production' &&
        (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:'))
      ) {
        return callback(null, true);
      }
      if (ALLOWED_ORIGINS.has(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origen CORS no permitido: ${origin}`));
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '10mb' }));

// Request logger
app.use((req: Request, _res: Response, next: NextFunction) => {
  console.log(`[${new Date().toLocaleTimeString()}] ${req.method} ${req.url}`);
  next();
});

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    service: 'PronounceIt Backend Service',
    message: 'Backend server is running with persistent JSON-file database',
    timestamp: new Date().toISOString(),
  });
});

// Mount Routes
app.use('/api/auth', authRoutes);
app.use('/api/words', wordsRoutes);
app.use('/api/tests', testsRoutes);
app.use('/api/discord', discordRoutes);
app.use('/api/updates', updatesRoutes);
app.use('/api/notion', notionRoutes);
app.use('/api/ota', otaRoutes);

// 404 Handler
app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: 'Endpoint no encontrado' });
});

// Global Error Handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Server Error:', err);
  const isProd = process.env.NODE_ENV === 'production';
  res.status(500).json({
    error: 'Internal Server Error',
    ...(isProd ? {} : { message: err.message }),
  });
});

// Initialize DB and start server
initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`\n======================================================`);
      console.log(`🚀 PronounceIt Backend listening on http://localhost:${PORT}`);
      console.log(`   - Auth API:   http://localhost:${PORT}/api/auth`);
      console.log(`   - Words API:  http://localhost:${PORT}/api/words`);
      console.log(`   - Tests API:   http://localhost:${PORT}/api/tests`);
      console.log(`   - Updates API: http://localhost:${PORT}/api/updates`);
      console.log(`   - Health:      http://localhost:${PORT}/api/health`);
      console.log(`======================================================\n`);

      // Initialize Discord Bot service
      createDiscordBot();

      // Initialize Monthly PDF Report Scheduler (Runs day 1 of each month)
      initMonthlyScheduler();

      // Check if a new version needs to be broadcast to registered users
      checkAndNotifyVersionUpdate({ force: false })
        .then((res) => {
          if (res.triggered) {
            console.log(`🚀 [UPDATES] ${res.message}`);
          } else {
            console.log(`ℹ️ [UPDATES] ${res.message}`);
          }
        })
        .catch((err) => {
          console.error('Error al comprobar actualizaciones automáticas:', err);
        });
    });
  })
  .catch((err) => {
    console.error('Failed to initialize database on startup:', err);
  });
