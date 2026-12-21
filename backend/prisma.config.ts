import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    // The fallback is only a local placeholder; production always supplies DATABASE_URL.
    url: process.env.DATABASE_URL || 'postgresql://localhost:5432/powercircle',
  },
});
