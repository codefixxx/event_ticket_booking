import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('POST /api/auth/register (Integration)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    const [{ db }] = await prisma.$queryRaw<Array<{ db: string }>>`
      SELECT current_database() AS db
    `;
    if (db !== 'neondb_test') {
      throw new Error(
        `Safety guard aborted TRUNCATE: expected neondb_test, got ${db}`,
      );
    }

    await prisma.$executeRaw`TRUNCATE TABLE "Booking", "EventChangeHistory", "Event", "User" RESTART IDENTITY CASCADE`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('I1 & I2 & I7 (Optional): registers publicly with no Authorization header, omits passwordHash, normalizes email, hashes untrimmed password, persists USER, and returns ISO-8601 createdAt', async () => {
    const rawUntrimmedPassword = '  Password123!  ';

    const res = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: '  Alice Smith  ',
        email: '  ALICE@Example.COM  ',
        password: rawUntrimmedPassword,
      })
      .expect(201);

    expect(Object.keys(res.body).sort()).toEqual([
      'createdAt',
      'email',
      'id',
      'name',
      'role',
    ]);
    expect('passwordHash' in res.body).toBe(false);
    expect(res.body.name).toBe('Alice Smith');
    expect(res.body.email).toBe('alice@example.com');
    expect(res.body.role).toBe('USER');

    // I7 (Optional): valid ISO-8601 UTC createdAt
    expect(typeof res.body.createdAt).toBe('string');
    expect(Number.isNaN(Date.parse(res.body.createdAt))).toBe(false);
    expect(res.body.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);

    // I2: real PostgreSQL persistence & bcrypt verification
    const dbUser = await prisma.user.findUnique({
      where: { email: 'alice@example.com' },
    });
    expect(dbUser).not.toBeNull();
    expect(dbUser!.name).toBe('Alice Smith');
    expect(dbUser!.role).toBe('USER');
    expect(dbUser!.passwordHash).not.toBe(rawUntrimmedPassword);
    expect(
      await bcrypt.compare(rawUntrimmedPassword, dbUser!.passwordHash),
    ).toBe(true);
  });

  it.each([
    ['missing fields', {}],
    [
      'whitespace-only name',
      { name: '   ', email: 'alice@example.com', password: 'Password123!' },
    ],
    [
      'invalid email',
      { name: 'Alice', email: 'not-an-email', password: 'Password123!' },
    ],
    [
      'null values',
      { name: null, email: 'alice@example.com', password: 'Password123!' },
    ],
    [
      'wrong field types',
      { name: 123, email: 'alice@example.com', password: 'Password123!' },
    ],
    [
      'extra role: ADMIN field',
      {
        name: 'Mallory',
        email: 'mallory@example.com',
        password: 'Password123!',
        role: 'ADMIN',
      },
    ],
  ])(
    'I3: rejects %s with 400 and leaves DB user count unchanged',
    async (_label, payload) => {
      const beforeCount = await prisma.user.count();

      await request(app.getHttpServer())
        .post('/api/auth/register')
        .send(payload)
        .expect(400);

      expect(await prisma.user.count()).toBe(beforeCount);
    },
  );

  it('I4: enforces 72 vs 73 UTF-8 byte password boundary (multibyte) with before/after DB counts', async () => {
    const valid72Bytes = '🔐'.repeat(18);
    const invalid73Bytes = '🔐'.repeat(18) + 'a';
    expect(Buffer.byteLength(valid72Bytes, 'utf8')).toBe(72);
    expect(Buffer.byteLength(invalid73Bytes, 'utf8')).toBe(73);

    const beforeValidCount = await prisma.user.count();
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Alice',
        email: 'alice72@example.com',
        password: valid72Bytes,
      })
      .expect(201);
    expect(await prisma.user.count()).toBe(beforeValidCount + 1);

    const beforeInvalidCount = await prisma.user.count();
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Bob',
        email: 'bob73@example.com',
        password: invalid73Bytes,
      })
      .expect(400);
    expect(await prisma.user.count()).toBe(beforeInvalidCount);
  });

  it('I5: rejects duplicate and case/whitespace-variant email with 409 and preserves original user fields', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Original Alice',
        email: 'alice@example.com',
        password: 'Password123!',
      })
      .expect(201);

    const originalUser = await prisma.user.findUnique({
      where: { email: 'alice@example.com' },
    });
    expect(originalUser).not.toBeNull();
    const beforeCount = await prisma.user.count();

    const dupRes = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Overwrite Attempt',
        email: '  ALICE@Example.COM  ',
        password: 'DifferentPassword123!',
      })
      .expect(409);

    expect(dupRes.body.message).toBeDefined();
    expect(await prisma.user.count()).toBe(beforeCount);

    const afterUser = await prisma.user.findUnique({
      where: { email: 'alice@example.com' },
    });
    expect(afterUser!.name).toBe(originalUser!.name);
    expect(afterUser!.passwordHash).toBe(originalUser!.passwordHash);
    expect(afterUser!.role).toBe(originalUser!.role);
  });

  it('I6: handles 5 concurrent duplicate-email signups cleanly (one 201, four 409s, 1 DB row)', async () => {
    const requests = [
      'race@example.com',
      '  RACE@example.com ',
      'Race@EXAMPLE.COM',
      'race@example.com',
      '  race@example.com',
    ].map((email, idx) =>
      request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          name: `Race User ${idx}`,
          email,
          password: 'Password123!',
        }),
    );

    const responses = await Promise.all(requests);
    const statuses = responses.map((r) => r.status).sort((a, b) => a - b);

    expect(statuses).toEqual([201, 409, 409, 409, 409]);
    expect(await prisma.user.count()).toBe(1);
  });
});
