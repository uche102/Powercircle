import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    // Prisma 7 uses this URL for CLI migrations. Prefer the direct connection;
    // the runtime adapter in src/lib/store.ts always uses DATABASE_URL.
    // No localhost fallback: an unset URL must not silently target another DB.
    url: process.env.DIRECT_URL?.trim() || process.env.DATABASE_URL?.trim() || undefined,
  },
});
