import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { createApiRouter } from './routes/api.js';
import { createStore } from './lib/store.js';
import { DomainError } from './lib/errors.js';

function validateRuntimeConfig() {
  const requiresStableSessionSecret = process.env.NODE_ENV === 'production' || Boolean(process.env.DATABASE_URL);
  if (requiresStableSessionSecret && (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32)) {
    throw new Error('AUTH_SECRET must be set to at least 32 characters in production or PostgreSQL mode. Refusing to start with an ephemeral session secret.');
  }
}

async function main() {
  validateRuntimeConfig();
  const store = await createStore();
  if (store.mode === 'demo') {
    console.warn('PowerCircle API is using the non-persistent in-memory demo store. Set DATABASE_URL for PostgreSQL persistence.');
  }
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '1mb' }));
  if (process.env.CORS_ORIGIN) app.use(cors({ origin: process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim()), credentials: true }));
  app.get('/', (_req, res) => res.json({ name: 'PowerCircle API', status: 'ok', mode: store.mode }));
  app.use('/api', createApiRouter(store));
  app.use((_req, res) => res.status(404).json({ error: 'API route not found.' }));
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof DomainError) return res.status(error.statusCode).json({ error: error.message });
    console.error(error);
    return res.status(500).json({ error: 'The server could not complete this request.' });
  });
  const port = Number(process.env.PORT || 3001);
  const server = app.listen(port, '0.0.0.0', () => console.log(`PowerCircle API listening on 0.0.0.0:${port} (${store.mode} mode)`));
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((error) => { console.error('Unable to start PowerCircle API', error); process.exit(1); });
