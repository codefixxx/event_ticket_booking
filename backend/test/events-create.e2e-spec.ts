import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('POST /api/events (Integration)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwtService: JwtService;
  let userToken: string;
  let adminToken: string;

  const futureDateIso = () => new Date(Date.now() + 86_400_000).toISOString();

  const validEventBody = (overrides: Record<string, unknown> = {}) => ({
    eventCode: '  conf-2026  ',
    name: '  Tech Summit  ',
    venue: '  Convention Center  ',
    category: 'CONFERENCE',
    dateTime: futureDateIso(),
    ticketPricePaise: 250000,
    totalSeats: 150,
    ...overrides,
  });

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
    jwtService = new JwtService({
      secret: configService.getOrThrow<string>('JWT_SECRET'),
    });

    userToken = await jwtService.signAsync({
      sub: '11111111-1111-1111-1111-111111111111',
      email: 'user@example.com',
      role: 'USER',
    });
    adminToken = await jwtService.signAsync({
      sub: '22222222-2222-2222-2222-222222222222',
      email: 'admin@example.com',
      role: 'ADMIN',
    });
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

  it('I1: rejects unauthenticated request with 401 Unauthorized', async () => {
    await request(app.getHttpServer())
      .post('/api/events')
      .send(validEventBody())
      .expect(401);
  });

  it('I2: rejects USER role with 403 Forbidden and leaves Event count unchanged', async () => {
    const beforeCount = await prisma.event.count();

    await request(app.getHttpServer())
      .post('/api/events')
      .set('Authorization', `Bearer ${userToken}`)
      .send(validEventBody())
      .expect(403);

    expect(await prisma.event.count()).toBe(beforeCount);
  });

  it('I3: creates event as ADMIN with normalized eventCode, ACTIVE status, and seatsAvailable === totalSeats', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(validEventBody())
      .expect(201);

    expect(res.body.eventCode).toBe('CONF-2026');
    expect(res.body.name).toBe('Tech Summit');
    expect(res.body.venue).toBe('Convention Center');
    expect(res.body.category).toBe('CONFERENCE');
    expect(res.body.ticketPricePaise).toBe(250000);
    expect(res.body.totalSeats).toBe(150);
    expect(res.body.seatsAvailable).toBe(150);
    expect(res.body.status).toBe('ACTIVE');

    const dbEvent = await prisma.event.findUnique({
      where: { eventCode: 'CONF-2026' },
    });
    expect(dbEvent).not.toBeNull();
    expect(dbEvent!.seatsAvailable).toBe(150);
  });

  it('I4: rejects past dateTime with 400 Bad Request and leaves DB unchanged', async () => {
    const beforeCount = await prisma.event.count();
    const pastIso = new Date(Date.now() - 60_000).toISOString();

    await request(app.getHttpServer())
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(validEventBody({ dateTime: pastIso }))
      .expect(400);

    expect(await prisma.event.count()).toBe(beforeCount);
  });

  it('I5: rejects duplicate and case/whitespace-variant eventCode with 409 Conflict without mutating existing event', async () => {
    await request(app.getHttpServer())
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(validEventBody({ eventCode: 'EVT-100', name: 'Original Event' }))
      .expect(201);

    const beforeCount = await prisma.event.count();

    await request(app.getHttpServer())
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(validEventBody({ eventCode: '  evt-100 ', name: 'Duplicate Attempt' }))
      .expect(409);

    expect(await prisma.event.count()).toBe(beforeCount);
    const saved = await prisma.event.findUnique({
      where: { eventCode: 'EVT-100' },
    });
    expect(saved!.name).toBe('Original Event');
  });

  it('I6: handles concurrent duplicate eventCode creation cleanly (one 201, two 409s, 1 DB row)', async () => {
    const codes = ['RACE-1', '  race-1 ', 'Race-1'];
    const responses = await Promise.all(
      codes.map((eventCode, idx) =>
        request(app.getHttpServer())
          .post('/api/events')
          .set('Authorization', `Bearer ${adminToken}`)
          .send(validEventBody({ eventCode, name: `Event ${idx}` })),
      ),
    );

    const statuses = responses.map((r) => r.status).sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409, 409]);
    expect(await prisma.event.count()).toBe(1);
  });
});
