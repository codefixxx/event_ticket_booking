import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('POST /api/events/:id/add-seats (Integration)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwtService: JwtService;

  const futureDate = (daysAhead = 5) =>
    new Date(Date.now() + daysAhead * 86_400_000);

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
        eventCode: `SEAT-EVT-${codeSeq}`,
        name: `Add Seats Event ${codeSeq}`,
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

  it('I1a: rejects unauthenticated POST /api/events/:id/add-seats with 401 without modifying Event', async () => {
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 5 });

    await request(app.getHttpServer())
      .post(`/api/events/${event.id}/add-seats`)
      .send({ seats: 5 })
      .expect(401);

    const unchanged = await prisma.event.findUnique({ where: { id: event.id } });
    expect(unchanged!.totalSeats).toBe(10);
    expect(unchanged!.seatsAvailable).toBe(5);
  });

  it('I1b: rejects USER role with 403 without modifying Event', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 5 });

    await request(app.getHttpServer())
      .post(`/api/events/${event.id}/add-seats`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ seats: 5 })
      .expect(403);

    const unchanged = await prisma.event.findUnique({ where: { id: event.id } });
    expect(unchanged!.totalSeats).toBe(10);
    expect(unchanged!.seatsAvailable).toBe(5);
  });

  it('I1c: allows ADMIN to add seats with 200', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 5 });

    await request(app.getHttpServer())
      .post(`/api/events/${event.id}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 5 })
      .expect(200);
  });

  it('I2a: returns 400 on invalid UUID', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );

    await request(app.getHttpServer())
      .post('/api/events/not-a-uuid/add-seats')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 5 })
      .expect(400);
  });

  it('I2b: returns 404 on nonexistent UUID', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );

    await request(app.getHttpServer())
      .post('/api/events/99999999-9999-4999-8999-999999999999/add-seats')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 5 })
      .expect(404);
  });

  it('I3: increments totalSeats and seatsAvailable atomically, returns scalar Event fields, and preserves confirmed bookings', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const { user: buyer } = await seedUserAndToken('USER', 'buyer@example.com');
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 0 });
    const booking = await prisma.booking.create({
      data: {
        userId: buyer.id,
        eventId: event.id,
        tickets: 10,
        unitPricePaise: 100_000,
        totalPricePaise: 1_000_000,
        status: 'CONFIRMED',
      },
    });

    const res = await request(app.getHttpServer())
      .post(`/api/events/${event.id}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 5 })
      .expect(200);

    const body = res.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(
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
    expect(body.totalSeats).toBe(15);
    expect(body.seatsAvailable).toBe(5);
    expect(body.bookings).toBeUndefined();
    expect(body.changeHistory).toBeUndefined();

    const updatedEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(updatedEvent!.totalSeats).toBe(15);
    expect(updatedEvent!.seatsAvailable).toBe(5);
    expect(updatedEvent!.totalSeats - updatedEvent!.seatsAvailable).toBe(10);

    const untouchedBooking = await prisma.booking.findUnique({
      where: { id: booking.id },
    });
    expect(untouchedBooking!.status).toBe('CONFIRMED');
    expect(untouchedBooking!.tickets).toBe(10);
  });

  it('I4: rejects past event with 409 without modifying seats, while allowing future event', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const pastEvent = await seedEvent({
      dateTime: new Date(Date.now() - 60_000),
      totalSeats: 20,
      seatsAvailable: 10,
    });
    const futureEvent = await seedEvent({
      dateTime: futureDate(5),
      totalSeats: 20,
      seatsAvailable: 10,
    });

    await request(app.getHttpServer())
      .post(`/api/events/${pastEvent.id}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 5 })
      .expect(409);

    const unchangedPast = await prisma.event.findUnique({
      where: { id: pastEvent.id },
    });
    expect(unchangedPast!.totalSeats).toBe(20);
    expect(unchangedPast!.seatsAvailable).toBe(10);

    await request(app.getHttpServer())
      .post(`/api/events/${futureEvent.id}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 5 })
      .expect(200);

    const updatedFuture = await prisma.event.findUnique({
      where: { id: futureEvent.id },
    });
    expect(updatedFuture!.totalSeats).toBe(25);
    expect(updatedFuture!.seatsAvailable).toBe(15);
  });

  it('I5: rejects CANCELLED event with 409 without modifying seats', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const cancelled = await seedEvent({
      status: 'CANCELLED',
      totalSeats: 20,
      seatsAvailable: 15,
    });

    await request(app.getHttpServer())
      .post(`/api/events/${cancelled.id}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 5 })
      .expect(409);

    const unchanged = await prisma.event.findUnique({
      where: { id: cancelled.id },
    });
    expect(unchanged!.totalSeats).toBe(20);
    expect(unchanged!.seatsAvailable).toBe(15);
  });

  it('I6: enforces 100000 totalSeats capacity cap (succeeds at 100000, rejects overflow with 409)', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const event = await seedEvent({
      totalSeats: 99_995,
      seatsAvailable: 99_995,
    });

    await request(app.getHttpServer())
      .post(`/api/events/${event.id}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 5 })
      .expect(200);

    const atCap = await prisma.event.findUnique({ where: { id: event.id } });
    expect(atCap!.totalSeats).toBe(100_000);
    expect(atCap!.seatsAvailable).toBe(100_000);

    await request(app.getHttpServer())
      .post(`/api/events/${event.id}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 1 })
      .expect(409);

    const stillAtCap = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(stillAtCap!.totalSeats).toBe(100_000);
    expect(stillAtCap!.seatsAvailable).toBe(100_000);
  });

  it.each([
    ['missing seats ({})', {}],
    ['zero (0)', { seats: 0 }],
    ['negative (-1)', { seats: -1 }],
    ['decimal (1.5)', { seats: 1.5 }],
    ['string ("10")', { seats: '10' }],
    ['null', { seats: null }],
    ['above max capacity (100001)', { seats: 100_001 }],
    ['extra totalSeats field', { seats: 5, totalSeats: 100 }],
    ['extra unknown field', { seats: 5, extra: true }],
  ])(
    'I7: rejects invalid payload (%s) with 400 and leaves DB unchanged',
    async (_label, payload) => {
      const { token: adminToken } = await seedUserAndToken(
        'ADMIN',
        'admin@example.com',
      );
      const event = await seedEvent({ totalSeats: 10, seatsAvailable: 5 });

      await request(app.getHttpServer())
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(payload)
        .expect(400);

      const unchanged = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(unchanged!.totalSeats).toBe(10);
      expect(unchanged!.seatsAvailable).toBe(5);
    },
  );

  it('I8a: serializes concurrent add-seats requests without lost updates', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const event = await seedEvent({ totalSeats: 50, seatsAvailable: 20 });

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 10 }),
      request(app.getHttpServer())
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 20 }),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    const finalEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(finalEvent!.totalSeats).toBe(80);
    expect(finalEvent!.seatsAvailable).toBe(50);
  });

  it('I8b: serializes concurrent add-seats across 100000 cap (one 200, one 409, final capacity 99996)', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const event = await seedEvent({
      totalSeats: 99_990,
      seatsAvailable: 99_990,
    });

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 6 }),
      request(app.getHttpServer())
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 6 }),
    ]);

    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 409]);

    const finalEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(finalEvent!.totalSeats).toBe(99_996);
    expect(finalEvent!.seatsAvailable).toBe(99_996);
  });
});
