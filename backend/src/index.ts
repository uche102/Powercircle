import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { createApiRouter } from './routes/api.js';
import { createStore } from './lib/store.js';
import { startHorizonPaymentReconciler } from './lib/payment-reconciliation-worker.js';
import { httpErrorHandler } from './lib/http-error-handler.js';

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
  const corsOrigins = [...new Set([
    'https://powercircle.vercel.app',
    ...(process.env.CORS_ORIGIN || '').split(',').map((origin) => origin.trim()).filter(Boolean),
  ])];
  // Keep the deployed web app working when CORS_ORIGIN was not configured;
  // OPTIONS must be answered before the authenticated API router is reached.
  app.use(cors({ origin: corsOrigins, credentials: true }));
  app.get('/', (_req, res) => res.json({
    name: 'PowerCircle API', status: 'ok', mode: store.mode,
    publicMarketplaceEnabled: process.env.PUBLIC_MARKETPLACE_ENABLED === 'true',
    publicUserAccountsEnabled: process.env.PUBLIC_USER_ACCOUNTS_ENABLED === 'true',
    paymentFlowsEnabled: process.env.PAYMENT_FLOWS_ENABLED === 'true',
  }));
  app.use('/api', createApiRouter(store));
  app.use((_req, res) => res.status(404).json({ error: 'API route not found.' }));
  app.use(httpErrorHandler);
  const port = Number(process.env.PORT || 3001);
  const server = app.listen(port, '0.0.0.0', () => console.log(`PowerCircle API listening on 0.0.0.0:${port} (${store.mode} mode)`));
  const paymentFlowsEnabled = process.env.PAYMENT_FLOWS_ENABLED === 'true';
  const stopPaymentReconciler = paymentFlowsEnabled ? startHorizonPaymentReconciler(store) : () => undefined;
  if (!paymentFlowsEnabled) console.info('Payment flows are paused (PAYMENT_FLOWS_ENABLED is not true).');
  const shutdown = () => { stopPaymentReconciler(); server.close(() => process.exit(0)); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((error) => { console.error('Unable to start PowerCircle API', error); process.exit(1); });
