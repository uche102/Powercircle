import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DemoStore } from './demo-store.js';
import type { Store } from '../types.js';

export async function createStore(): Promise<Store> {
  if (!process.env.DATABASE_URL) return new DemoStore();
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
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
  const client = new PrismaClient({ adapter });
  const { PrismaStore } = await import('./prisma-store.js');
  return new PrismaStore(client);
}
