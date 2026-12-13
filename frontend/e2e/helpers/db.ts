import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Pool as PgPool } from 'pg';

const require = createRequire(import.meta.url);
const { Pool } = require('../../../backend/node_modules/pg') as {
  Pool: new (config: { connectionString: string }) => PgPool;
};
const bcrypt = require('../../../backend/node_modules/bcrypt') as {
  hash: (data: string, saltOrRounds: number) => Promise<string>;
};

function loadTestDatabaseUrl(): string {
  const envPath = path.resolve(import.meta.dirname, '../../../backend/.env.test');
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^DATABASE_URL=(.+)$/);
    if (match) {
      return match[1].trim().replace(/^['"]|['"]$/g, '');
    }
  }
  throw new Error('DATABASE_URL not found in backend/.env.test');
}

function assertSafeTestDatabase(urlString: string): void {
  const parsed = new URL(urlString);
  const dbName = parsed.pathname.replace(/^\//, '');
  if (dbName !== 'neondb_test') {
    throw new Error(
      `Refusing to run E2E DB helper against non-test database: "${dbName}"`,
    );
  }
}

let pool: PgPool | null = null;

function getPool(): PgPool {
  if (!pool) {
    const url = loadTestDatabaseUrl();
    assertSafeTestDatabase(url);
    pool = new Pool({ connectionString: url });
  }
  return pool;
}

export async function closeDbPool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

export async function resetTestDatabase(): Promise<void> {
  const db = getPool();
  await db.query(
    'TRUNCATE TABLE "EventChangeHistory", "Booking", "Event", "User" RESTART IDENTITY CASCADE',
  );
}

export async function seedAdminUser(
  overrides: { name?: string; email?: string; password?: string } = {},
): Promise<{ id: string; email: string; password: string }> {
  const db = getPool();
  const name = overrides.name ?? 'E2E Admin';
  const email = (overrides.email ?? 'admin@test.local').toLowerCase();
  const password = overrides.password ?? 'AdminPass123!';
  const passwordHash = await bcrypt.hash(password, 10);

  const result = await db.query<{ id: string }>(
    `INSERT INTO "User" ("id", "name", "email", "passwordHash", "role", "createdAt", "updatedAt")
     VALUES (gen_random_uuid(), $1, $2, $3, 'ADMIN', NOW(), NOW())
     RETURNING "id"`,
    [name, email, passwordHash],
  );

  return { id: result.rows[0].id, email, password };
}

export async function seedUser(
  overrides: { name?: string; email?: string; password?: string } = {},
): Promise<{ id: string; email: string; password: string }> {
  const db = getPool();
  const name = overrides.name ?? 'E2E User';
  const email = (overrides.email ?? 'user@test.local').toLowerCase();
  const password = overrides.password ?? 'UserPass123!';
  const passwordHash = await bcrypt.hash(password, 10);

  const result = await db.query<{ id: string }>(
    `INSERT INTO "User" ("id", "name", "email", "passwordHash", "role", "createdAt", "updatedAt")
     VALUES (gen_random_uuid(), $1, $2, $3, 'USER', NOW(), NOW())
     RETURNING "id"`,
    [name, email, passwordHash],
  );

  return { id: result.rows[0].id, email, password };
}

export interface SeedEventInput {
  eventCode: string;
  name: string;
  venue: string;
  category?: 'CONCERT' | 'CONFERENCE' | 'SPORTS' | 'THEATRE' | 'OTHER';
  dateTime: Date;
  ticketPricePaise: number;
  totalSeats: number;
  seatsAvailable?: number;
  status?: 'ACTIVE' | 'CANCELLED';
}

export async function seedEvent(input: SeedEventInput): Promise<{ id: string }> {
  const db = getPool();
  const seatsAvailable = input.seatsAvailable ?? input.totalSeats;
  const result = await db.query<{ id: string }>(
    `INSERT INTO "Event" (
       "id", "eventCode", "name", "venue", "category",
       "dateTime", "ticketPricePaise", "totalSeats", "seatsAvailable",
       "status", "createdAt", "updatedAt"
     )
     VALUES (
       gen_random_uuid(), $1, $2, $3, $4::"EventCategory",
       $5, $6, $7, $8,
       $9::"EventStatus", NOW(), NOW()
     )
     RETURNING "id"`,
    [
      input.eventCode.trim().toUpperCase(),
      input.name,
      input.venue,
      input.category ?? 'CONCERT',
      input.dateTime.toISOString(),
      input.ticketPricePaise,
      input.totalSeats,
      seatsAvailable,
      input.status ?? 'ACTIVE',
    ],
  );
  return { id: result.rows[0].id };
}

export async function queryRows<T extends Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const db = getPool();
  const res = await db.query<T>(sql, params);
  return res.rows;
}
