import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('POST /api/auth/login (Integration)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwtService: JwtService;
  let jwtSecret: string;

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
    const configService = app.get(ConfigService);
    jwtSecret = configService.getOrThrow<string>('JWT_SECRET');
    jwtService = new JwtService({ secret: jwtSecret });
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

  it('I1: logs in a USER with no Authorization header, normalizes email, keeps password untrimmed, omits passwordHash, and issues a valid JWT', async () => {
    const rawPassword = '  Password123!  ';
    const passwordHash = await bcrypt.hash(rawPassword, 10);
    const createdUser = await prisma.user.create({
      data: {
        name: 'Alice Smith',
        email: 'alice@example.com',
        passwordHash,
        role: 'USER',
      },
    });

    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: '  ALICE@Example.COM  ',
        password: rawPassword,
      })
      .expect(200);

    expect(typeof res.body.accessToken).toBe('string');
    expect(res.body.user).toEqual({
      id: createdUser.id,
      name: 'Alice Smith',
      email: 'alice@example.com',
      role: 'USER',
    });
    expect('passwordHash' in res.body.user).toBe(false);

    const payload = await jwtService.verifyAsync<{
      sub: string;
      email: string;
      role: string;
      exp: number;
    }>(res.body.accessToken, { secret: jwtSecret });

    expect(payload.sub).toBe(createdUser.id);
    expect(payload.email).toBe('alice@example.com');
    expect(payload.role).toBe('USER');
    expect(typeof payload.exp).toBe('number');
  });

  it('I2: logs in a seeded ADMIN and embeds ADMIN role in response and JWT', async () => {
    const passwordHash = await bcrypt.hash('AdminPass123!', 10);
    const adminUser = await prisma.user.create({
      data: {
        name: 'Seed Admin',
        email: 'admin@example.com',
        passwordHash,
        role: 'ADMIN',
      },
    });

    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'admin@example.com',
        password: 'AdminPass123!',
      })
      .expect(200);

    expect(res.body.user.role).toBe('ADMIN');
    const payload = await jwtService.verifyAsync<{
      sub: string;
      email: string;
      role: string;
    }>(res.body.accessToken, { secret: jwtSecret });

    expect(payload.sub).toBe(adminUser.id);
    expect(payload.role).toBe('ADMIN');
  });

  it.each([
    ['missing fields', {}],
    ['invalid email', { email: 'not-an-email', password: 'Password123!' }],
    [
      'extra role field',
      { email: 'alice@example.com', password: 'Password123!', role: 'ADMIN' },
    ],
  ])('I3: rejects %s with 400 Bad Request', async (_label, payload) => {
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send(payload)
      .expect(400);
  });

  it('I4: returns 401 with generic error for unknown email without mutating DB', async () => {
    const beforeCount = await prisma.user.count();

    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'nobody@example.com',
        password: 'Password123!',
      })
      .expect(401);

    expect(res.body.message).toBe('Invalid credentials');
    expect(await prisma.user.count()).toBe(beforeCount);
  });

  it('I5: returns 401 with the exact same generic error for wrong password without mutating DB', async () => {
    const passwordHash = await bcrypt.hash('Password123!', 10);
    await prisma.user.create({
      data: {
        name: 'Alice',
        email: 'alice@example.com',
        passwordHash,
        role: 'USER',
      },
    });

    const beforeCount = await prisma.user.count();

    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'alice@example.com',
        password: 'WrongPassword!',
      })
      .expect(401);

    expect(res.body.message).toBe('Invalid credentials');
    expect(await prisma.user.count()).toBe(beforeCount);
  });
});
