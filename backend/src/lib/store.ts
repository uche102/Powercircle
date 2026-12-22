import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DemoStore } from './demo-store.js';
import { getRuntimeDatabaseUrl, verifyDatabaseConnection } from './database-config.js';
import type { Store } from '../types.js';

export async function createStore(): Promise<Store> {
  const databaseUrl = getRuntimeDatabaseUrl();
  if (!databaseUrl) return new DemoStore();
  const { PrismaPg } = await import('@prisma/adapter-pg');
  // Prisma 7 generates TypeScript source. Resolve the source entrypoint in tsx
  // development and the compiled entrypoint after `tsc` in production.
  const jsClient = new URL('../generated/prisma/client.js', import.meta.url);
  const tsClient = new URL('../generated/prisma/client.ts', import.meta.url);
  const clientUrl = existsSync(fileURLToPath(jsClient)) ? jsClient
    : existsSync(fileURLToPath(tsClient)) ? tsClient : undefined;
  if (!clientUrl) {
    throw new Error('Prisma client is not generated. Run npm --prefix backend run prisma:generate before starting PostgreSQL mode.');
  }
  const { PrismaClient } = await import(clientUrl.href);
  const adapter = new PrismaPg({ connectionString: databaseUrl });
  const client = new PrismaClient({ adapter });
  // Do not listen until PostgreSQL has completed a real connection round trip.
  await verifyDatabaseConnection(client);
  const { PrismaStore } = await import('./prisma-store.js');
  return new PrismaStore(client);
}
