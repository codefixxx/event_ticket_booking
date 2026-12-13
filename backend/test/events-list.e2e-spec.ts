import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('GET /api/events (Integration)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwtService: JwtService;

  const futureDate = (daysAhead = 5) =>
    new Date(Date.now() + daysAhead * 86_400_000);

  const pastDate = (daysAgo = 1) =>
    new Date(Date.now() - daysAgo * 86_400_000);

  const seedUserAndToken = async (role: 'USER' | 'ADMIN', email: string) => {
    const user = await prisma.user.create({
      data: {
        name: `${role} Test`,
        email,
        passwordHash: 'hashed',
        role,
      },
    });
    const token = await jwtService.signAsync({
      sub: user.id,
      email: user.email,
      role,
    });
    return { user, token };
  };

  let codeSeq = 0;
  const seedEvent = (overrides: Record<string, unknown> = {}) => {
    codeSeq += 1;
    return prisma.event.create({
      data: {
        eventCode: `LIST-EVT-${codeSeq}`,
        name: `List Test Event ${codeSeq}`,
        venue: 'Main Hall',
        category: 'CONCERT',
        dateTime: futureDate(5),
        ticketPricePaise: 100_000,
        totalSeats: 10,
        seatsAvailable: 10,
        status: 'ACTIVE',
        ...overrides,
      },
    });
  };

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
    codeSeq = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  it('I1: rejects unauthenticated GET /api/events with 401 and allows authenticated USER with 200', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    await request(app.getHttpServer()).get('/api/events').expect(401);

    await request(app.getHttpServer())
      .get('/api/events')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
  });

  it('I2: returns only upcoming ACTIVE events (including sold-out) ordered by dateTime ASC, excluding past and CANCELLED events', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    const laterActive = await seedEvent({
      eventCode: 'EVT-5D',
      dateTime: futureDate(5),
      seatsAvailable: 10,
    });
    const soonestActive = await seedEvent({
      eventCode: 'EVT-1D',
      dateTime: futureDate(1),
      seatsAvailable: 5,
    });
    const soldOutActive = await seedEvent({
      eventCode: 'EVT-3D-SOLDOUT',
      dateTime: futureDate(3),
      seatsAvailable: 0,
    });
    await seedEvent({
      eventCode: 'EVT-PAST',
      dateTime: pastDate(1),
      status: 'ACTIVE',
    });
    await seedEvent({
      eventCode: 'EVT-CANCELLED',
      dateTime: futureDate(2),
      status: 'CANCELLED',
    });

    const res = await request(app.getHttpServer())
      .get('/api/events')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);

    expect(Array.isArray(res.body)).toBe(true);
    const items = res.body as Array<{ id: string; seatsAvailable: number }>;
    expect(items.map((e) => e.id)).toEqual([
      soonestActive.id,
      soldOutActive.id,
      laterActive.id,
    ]);
    expect(items[1].seatsAvailable).toBe(0);
  });

  it('I3: orders events with identical dateTime deterministically by id ASC', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    const sharedDate = futureDate(3);
    const idHigh = '00000000-0000-4000-8000-000000000002';
    const idLow = '00000000-0000-4000-8000-000000000001';

    await seedEvent({
      id: idHigh,
      eventCode: 'TIE-HIGH',
      dateTime: sharedDate,
    });
    await seedEvent({
      id: idLow,
      eventCode: 'TIE-LOW',
      dateTime: sharedDate,
    });

    const res = await request(app.getHttpServer())
      .get('/api/events')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);

    const items = res.body as Array<{ id: string }>;
    expect(items.map((e) => e.id)).toEqual([idLow, idHigh]);
  });

  it('I4: excludes event 60 seconds in the past and includes event 60 seconds in the future', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    const nowMs = Date.now();
    await seedEvent({
      eventCode: 'PAST-60S',
      dateTime: new Date(nowMs - 60_000),
    });
    const nearFuture = await seedEvent({
      eventCode: 'FUTURE-60S',
      dateTime: new Date(nowMs + 60_000),
    });

    const res = await request(app.getHttpServer())
      .get('/api/events')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);

    const items = res.body as Array<{ id: string }>;
    expect(items.map((e) => e.id)).toEqual([nearFuture.id]);
  });

  it('I5: returns 200 with [] when no upcoming ACTIVE events exist', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    await seedEvent({
      eventCode: 'ONLY-PAST',
      dateTime: pastDate(2),
      status: 'ACTIVE',
    });
    await seedEvent({
      eventCode: 'ONLY-CANCELLED',
      dateTime: futureDate(2),
      status: 'CANCELLED',
    });

    const res = await request(app.getHttpServer())
      .get('/api/events')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);

    expect(res.body).toEqual([]);
  });

  it('I6: forbids USER from includePast=true (403) while allowing includePast=false (200 upcoming only)', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    await seedEvent({ eventCode: 'PAST-EVT', dateTime: pastDate(1) });
    const futureEvt = await seedEvent({
      eventCode: 'FUTURE-EVT',
      dateTime: futureDate(2),
    });

    await request(app.getHttpServer())
      .get('/api/events?includePast=true')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);

    const res = await request(app.getHttpServer())
      .get('/api/events?includePast=false')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);

    const items = res.body as Array<{ id: string }>;
    expect(items.map((e) => e.id)).toEqual([futureEvt.id]);
  });

  it('I7: allows ADMIN includePast=true to see past and upcoming ACTIVE events ordered by dateTime ASC, still excluding CANCELLED', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );

    const pastActive = await seedEvent({
      eventCode: 'ADM-PAST',
      dateTime: pastDate(2),
      status: 'ACTIVE',
    });
    const futureActive = await seedEvent({
      eventCode: 'ADM-FUTURE',
      dateTime: futureDate(2),
      status: 'ACTIVE',
    });
    await seedEvent({
      eventCode: 'ADM-PAST-CANCELLED',
      dateTime: pastDate(1),
      status: 'CANCELLED',
    });
    await seedEvent({
      eventCode: 'ADM-FUTURE-CANCELLED',
      dateTime: futureDate(1),
      status: 'CANCELLED',
    });

    const defaultRes = await request(app.getHttpServer())
      .get('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect((defaultRes.body as Array<{ id: string }>).map((e) => e.id)).toEqual([
      futureActive.id,
    ]);

    const includePastRes = await request(app.getHttpServer())
      .get('/api/events?includePast=true')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(
      (includePastRes.body as Array<{ id: string }>).map((e) => e.id),
    ).toEqual([pastActive.id, futureActive.id]);
  });

  it('I8: rejects invalid includePast and unknown query parameters with 400 Bad Request', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );

    await request(app.getHttpServer())
      .get('/api/events?includePast=maybe')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);

    await request(app.getHttpServer())
      .get('/api/events?unknownParam=1')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
  });

  it('I9: returns expected Event scalar fields (ticketPricePaise) without bookings or changeHistory', async () => {
    const { user: admin } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const { user: buyer, token: buyerToken } = await seedUserAndToken(
      'USER',
      'buyer@example.com',
    );

    const event = await seedEvent({
      eventCode: 'SHAPE-1',
      name: 'Shape Event',
      venue: 'Hall A',
      category: 'THEATRE',
      ticketPricePaise: 125_000,
      totalSeats: 50,
      seatsAvailable: 48,
    });

    await prisma.booking.create({
      data: {
        userId: buyer.id,
        eventId: event.id,
        tickets: 2,
        unitPricePaise: 125_000,
        totalPricePaise: 250_000,
        status: 'CONFIRMED',
      },
    });

    await prisma.eventChangeHistory.create({
      data: {
        eventId: event.id,
        previousDateTime: futureDate(4),
        newDateTime: event.dateTime,
        changedById: admin.id,
      },
    });

    const res = await request(app.getHttpServer())
      .get('/api/events')
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);

    const items = res.body as Array<Record<string, unknown>>;
    expect(items).toHaveLength(1);
    const item = items[0];

    expect(Object.keys(item).sort()).toEqual(
      [
        'id',
        'eventCode',
        'name',
        'venue',
        'category',
        'dateTime',
        'ticketPricePaise',
        'totalSeats',
        'seatsAvailable',
        'status',
        'createdAt',
        'updatedAt',
      ].sort(),
    );
    expect(item.id).toBe(event.id);
    expect(item.eventCode).toBe('SHAPE-1');
    expect(item.ticketPricePaise).toBe(125_000);
    expect(item.bookings).toBeUndefined();
    expect(item.changeHistory).toBeUndefined();
  });
});
