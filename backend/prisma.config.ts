import { config } from 'dotenv';
import { defineConfig, env } from 'prisma/config';

const envFiles =
  process.env.NODE_ENV === 'test'
    ? ['.env.test']
    : ['.env.dev', '.env.local', '.env'];

config({ path: envFiles });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'node prisma/seed.ts',
  },
  datasource: {
    url: env('DATABASE_URL_UNPOOLED'),
  },
});
