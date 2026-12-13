import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { seedAdmin } from '../prisma/seed.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Admin Seed Script (Integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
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

  it.each([
    ['missing ADMIN_NAME', { ADMIN_EMAIL: 'admin@example.com', ADMIN_PASSWORD: 'Password123!' }],
    ['blank ADMIN_NAME', { ADMIN_NAME: '   ', ADMIN_EMAIL: 'admin@example.com', ADMIN_PASSWORD: 'Password123!' }],
    ['missing ADMIN_EMAIL', { ADMIN_NAME: 'Admin', ADMIN_PASSWORD: 'Password123!' }],
    ['missing ADMIN_PASSWORD', { ADMIN_NAME: 'Admin', ADMIN_EMAIL: 'admin@example.com' }],
  ])('S1: throws when %s without creating any user', async (_label, env) => {
    await expect(seedAdmin(prisma, env)).rejects.toThrow();
    expect(await prisma.user.count()).toBe(0);
  });

  it('S2: creates ADMIN user with normalized email, trimmed name, and bcrypt-hashed password', async () => {
    await seedAdmin(prisma, {
      ADMIN_NAME: '  Platform Admin  ',
      ADMIN_EMAIL: '  Admin@Example.com  ',
      ADMIN_PASSWORD: 'StrongAdminPassword123!',
    });

    const users = await prisma.user.findMany();
    expect(users).toHaveLength(1);
    const admin = users[0];
    expect(admin.name).toBe('Platform Admin');
    expect(admin.email).toBe('admin@example.com');
    expect(admin.role).toBe('ADMIN');
    expect(admin.passwordHash).not.toBe('StrongAdminPassword123!');
    expect(
      await bcrypt.compare('StrongAdminPassword123!', admin.passwordHash),
    ).toBe(true);
  });

  it('S3: is idempotent and does not duplicate or overwrite existing admin password/name', async () => {
    await seedAdmin(prisma, {
      ADMIN_NAME: 'Initial Admin',
      ADMIN_EMAIL: 'admin@example.com',
      ADMIN_PASSWORD: 'OriginalPassword123!',
    });

    const first = await prisma.user.findUnique({
      where: { email: 'admin@example.com' },
    });

    await seedAdmin(prisma, {
      ADMIN_NAME: 'Different Name',
      ADMIN_EMAIL: 'ADMIN@example.com',
      ADMIN_PASSWORD: 'NewAttemptedPassword123!',
    });

    const users = await prisma.user.findMany();
    expect(users).toHaveLength(1);
    expect(users[0].name).toBe('Initial Admin');
    expect(users[0].passwordHash).toBe(first!.passwordHash);
    expect(users[0].role).toBe('ADMIN');
    expect(
      await bcrypt.compare('OriginalPassword123!', users[0].passwordHash),
    ).toBe(true);
  });

  it('S4: rejects if a non-ADMIN user already owns ADMIN_EMAIL without promoting or modifying them', async () => {
    const existingHash = await bcrypt.hash('UserPassword123!', 10);
    await prisma.user.create({
      data: {
        name: 'Regular User',
        email: 'admin@example.com',
        passwordHash: existingHash,
        role: 'USER',
      },
    });

    await expect(
      seedAdmin(prisma, {
        ADMIN_NAME: 'Admin',
        ADMIN_EMAIL: 'admin@example.com',
        ADMIN_PASSWORD: 'StrongAdminPassword123!',
      }),
    ).rejects.toThrow();

    const user = await prisma.user.findUnique({
      where: { email: 'admin@example.com' },
    });
    expect(user!.role).toBe('USER');
    expect(user!.passwordHash).toBe(existingHash);
  });
});
