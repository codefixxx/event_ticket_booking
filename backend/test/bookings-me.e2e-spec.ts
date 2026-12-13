import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('GET /api/bookings/me (Integration)', () => {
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
        passwordHash: 'secret-hashed-password',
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
        eventCode: `ME-EVT-${codeSeq}`,
        name: `My Bookings Event ${codeSeq}`,
        venue: 'Main Hall',
        category: 'CONCERT',
        dateTime: futureDate(5),
        ticketPricePaise: 100_000,
        totalSeats: 20,
        seatsAvailable: 15,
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

  it('I1a: rejects unauthenticated GET /api/bookings/me with 401', async () => {
    await request(app.getHttpServer()).get('/api/bookings/me').expect(401);
  });

  it('I1b: allows authenticated USER on GET /api/bookings/me with 200', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    await request(app.getHttpServer())
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
  });

  it('I1c: allows authenticated ADMIN on GET /api/bookings/me with 200', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );

    await request(app.getHttpServer())
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
  });

  it('I2: returns strictly current user bookings for both USER and ADMIN', async () => {
    const { user: userA, token: userAToken } = await seedUserAndToken(
      'USER',
      'user-a@example.com',
    );
    const { user: userB } = await seedUserAndToken('USER', 'user-b@example.com');
    const { user: admin, token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const event = await seedEvent();

    const bookingA = await prisma.booking.create({
      data: {
        userId: userA.id,
        eventId: event.id,
        tickets: 2,
        unitPricePaise: 100_000,
        totalPricePaise: 200_000,
        status: 'CONFIRMED',
      },
    });
    await prisma.booking.create({
      data: {
        userId: userB.id,
        eventId: event.id,
        tickets: 3,
        unitPricePaise: 100_000,
        totalPricePaise: 300_000,
        status: 'CONFIRMED',
      },
    });
    const bookingAdmin = await prisma.booking.create({
      data: {
        userId: admin.id,
        eventId: event.id,
        tickets: 1,
        unitPricePaise: 100_000,
        totalPricePaise: 100_000,
        status: 'CONFIRMED',
      },
    });

    const userRes = await request(app.getHttpServer())
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(200);
    expect((userRes.body as Array<{ id: string }>).map((b) => b.id)).toEqual([
      bookingA.id,
    ]);

    const adminRes = await request(app.getHttpServer())
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect((adminRes.body as Array<{ id: string }>).map((b) => b.id)).toEqual([
      bookingAdmin.id,
    ]);
  });

  it('I3: includes CONFIRMED and CANCELLED bookings across future, past, and CANCELLED events with snapshotted prices', async () => {
    const { user, token } = await seedUserAndToken('USER', 'user@example.com');
    const { user: admin } = await seedUserAndToken('ADMIN', 'admin@example.com');

    const activeFuture = await seedEvent({
      eventCode: 'ME-ACTIVE',
      ticketPricePaise: 200_000,
      dateTime: futureDate(4),
    });
    const activePast = await seedEvent({
      eventCode: 'ME-PAST',
      dateTime: pastDate(2),
    });
    const cancelledEvent = await seedEvent({
      eventCode: 'ME-CANCELLED',
      status: 'CANCELLED',
    });

    const confirmedBooking = await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: activeFuture.id,
        tickets: 2,
        unitPricePaise: 120_000,
        totalPricePaise: 240_000,
        status: 'CONFIRMED',
        bookedAt: new Date(Date.now() - 3_000),
      },
    });
    const userCancelled = await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: activePast.id,
        tickets: 1,
        unitPricePaise: 100_000,
        totalPricePaise: 100_000,
        status: 'CANCELLED',
        bookedAt: new Date(Date.now() - 2_000),
        cancelledAt: new Date(),
        cancellationReason: 'USER_REQUEST',
        cancelledById: user.id,
      },
    });
    const eventCancelled = await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: cancelledEvent.id,
        tickets: 3,
        unitPricePaise: 100_000,
        totalPricePaise: 300_000,
        status: 'CANCELLED',
        bookedAt: new Date(Date.now() - 1_000),
        cancelledAt: new Date(),
        cancellationReason: 'EVENT_CANCELLED',
        cancelledById: admin.id,
      },
    });

    const res = await request(app.getHttpServer())
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const items = res.body as Array<{
      id: string;
      unitPricePaise: number;
      totalPricePaise: number;
      status: string;
    }>;
    expect(items.map((b) => b.id)).toEqual([
      eventCancelled.id,
      userCancelled.id,
      confirmedBooking.id,
    ]);
    expect(items[2].unitPricePaise).toBe(120_000);
    expect(items[2].totalPricePaise).toBe(240_000);
  });

  it('I4: orders bookings deterministically by bookedAt DESC, id DESC', async () => {
    const { user, token } = await seedUserAndToken('USER', 'user@example.com');
    const event = await seedEvent();

    const olderTime = new Date(Date.now() - 60_000);
    const sharedNewTime = new Date(Date.now() - 10_000);

    const older = await prisma.booking.create({
      data: {
        id: '00000000-0000-4000-8000-000000000009',
        userId: user.id,
        eventId: event.id,
        tickets: 1,
        unitPricePaise: 100_000,
        totalPricePaise: 100_000,
        bookedAt: olderTime,
      },
    });
    const newerLowId = await prisma.booking.create({
      data: {
        id: '00000000-0000-4000-8000-000000000001',
        userId: user.id,
        eventId: event.id,
        tickets: 1,
        unitPricePaise: 100_000,
        totalPricePaise: 100_000,
        bookedAt: sharedNewTime,
      },
    });
    const newerHighId = await prisma.booking.create({
      data: {
        id: '00000000-0000-4000-8000-000000000002',
        userId: user.id,
        eventId: event.id,
        tickets: 1,
        unitPricePaise: 100_000,
        totalPricePaise: 100_000,
        bookedAt: sharedNewTime,
      },
    });

    const res = await request(app.getHttpServer())
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect((res.body as Array<{ id: string }>).map((b) => b.id)).toEqual([
      newerHighId.id,
      newerLowId.id,
      older.id,
    ]);
  });

  it('I5: returns 200 with [] when current user has no bookings', async () => {
    const { token: emptyUserToken } = await seedUserAndToken(
      'USER',
      'empty@example.com',
    );
    const { user: otherUser } = await seedUserAndToken(
      'USER',
      'other@example.com',
    );
    const event = await seedEvent();

    await prisma.booking.create({
      data: {
        userId: otherUser.id,
        eventId: event.id,
        tickets: 1,
        unitPricePaise: 100_000,
        totalPricePaise: 100_000,
      },
    });

    const res = await request(app.getHttpServer())
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${emptyUserToken}`)
      .expect(200);

    expect(res.body).toEqual([]);
  });

  it('I6: returns Booking fields plus safe event summary without user or passwordHash', async () => {
    const { user, token } = await seedUserAndToken('USER', 'user@example.com');
    const event = await seedEvent({
      eventCode: 'ME-SHAPE',
      name: 'Shape Concert',
      venue: 'Arena 1',
      category: 'CONCERT',
    });
    const booking = await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: event.id,
        tickets: 2,
        unitPricePaise: 100_000,
        totalPricePaise: 200_000,
        status: 'CONFIRMED',
      },
    });

    const res = await request(app.getHttpServer())
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const items = res.body as Array<Record<string, unknown>>;
    expect(items).toHaveLength(1);
    const item = items[0];

    expect(Object.keys(item).sort()).toEqual(
      [
        'id',
        'userId',
        'eventId',
        'tickets',
        'unitPricePaise',
        'totalPricePaise',
        'status',
        'bookedAt',
        'cancelledAt',
        'cancellationReason',
        'cancelledById',
        'event',
      ].sort(),
    );
    expect(item.id).toBe(booking.id);
    expect(item.user).toBeUndefined();
    expect(item.passwordHash).toBeUndefined();

    const eventSummary = item.event as Record<string, unknown>;
    expect(Object.keys(eventSummary).sort()).toEqual(
      [
        'id',
        'eventCode',
        'name',
        'venue',
        'category',
        'dateTime',
        'status',
      ].sort(),
    );
    expect(eventSummary.id).toBe(event.id);
    expect(eventSummary.eventCode).toBe('ME-SHAPE');
  });
});
