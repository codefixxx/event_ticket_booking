import { pathToFileURL } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { config } from 'dotenv';
import { Pool } from 'pg';

export interface SeedAdminEnv {
  ADMIN_NAME?: string;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
}

export async function seedAdmin(
  prisma: PrismaClient,
  env: SeedAdminEnv,
): Promise<{ created: boolean; email: string }> {
  const name = env.ADMIN_NAME?.trim() ?? '';
  const email = env.ADMIN_EMAIL?.trim().toLowerCase() ?? '';
  const password = env.ADMIN_PASSWORD ?? '';

  if (!name) {
    throw new Error('ADMIN_NAME must be provided and non-empty');
  }
  if (!email) {
    throw new Error('ADMIN_EMAIL must be provided and non-empty');
  }
  if (!password) {
    throw new Error('ADMIN_PASSWORD must be provided and non-empty');
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    if (existing.role !== 'ADMIN') {
      throw new Error(
        `Cannot seed admin: email ${email} already belongs to a ${existing.role} user`,
      );
    }
    return { created: false, email };
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.create({
    data: {
      name,
      email,
      passwordHash,
      role: 'ADMIN',
    },
  });

  return { created: true, email };
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const envFiles =
    process.env.NODE_ENV === 'test'
      ? ['.env.test']
      : ['.env.dev', '.env.local', '.env'];

  config({ path: envFiles });

  const connectionString =
    process.env.DATABASE_URL ?? process.env.DATABASE_URL_UNPOOLED;

  if (!connectionString) {
    throw new Error('DATABASE_URL or DATABASE_URL_UNPOOLED must be set');
  }

  const pool = new Pool({ connectionString });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  try {
    const result = await seedAdmin(prisma, process.env);
    console.log(
      result.created
        ? `Seeded admin user: ${result.email}`
        : `Admin user already exists (unchanged): ${result.email}`,
    );
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}
