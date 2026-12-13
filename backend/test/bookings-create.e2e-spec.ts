import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('POST /api/events/:id/book (Integration)', () => {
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
        eventCode: `BOOK-EVT-${codeSeq}`,
        name: `Book Test Event ${codeSeq}`,
        venue: 'Main Hall',
        category: 'CONCERT',
        dateTime: futureDate(5),
        ticketPricePaise: 150_000,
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

  it('I1a: rejects unauthenticated POST /api/events/:id/book with 401 without modifying Event or Booking', async () => {
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 10 });

    await request(app.getHttpServer())
      .post(`/api/events/${event.id}/book`)
      .send({ tickets: 2 })
      .expect(401);

    const unchanged = await prisma.event.findUnique({ where: { id: event.id } });
    expect(unchanged!.seatsAvailable).toBe(10);
    expect(await prisma.booking.count()).toBe(0);
  });

  it('I1b: allows authenticated USER to book tickets with 201', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 10 });

    await request(app.getHttpServer())
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ tickets: 2 })
      .expect(201);
  });

  it('I1c: allows authenticated ADMIN to book tickets with 201', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 10 });

    await request(app.getHttpServer())
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tickets: 2 })
      .expect(201);
  });

  it('I2a: returns 400 on invalid UUID', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    await request(app.getHttpServer())
      .post('/api/events/not-a-uuid/book')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ tickets: 1 })
      .expect(400);
  });

  it('I2b: returns 404 Event not found on nonexistent UUID', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    const res = await request(app.getHttpServer())
      .post('/api/events/99999999-9999-4999-8999-999999999999/book')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ tickets: 1 })
      .expect(404);

    expect((res.body as { message?: string }).message).toBe('Event not found');
  });

  it('I3a: books last available seats, snapshots price, decrements seatsAvailable to 0, and returns scalar Booking fields', async () => {
    const { user, token: userToken } = await seedUserAndToken(
      'USER',
      'buyer@example.com',
    );
    const event = await seedEvent({
      ticketPricePaise: 150_000,
      totalSeats: 10,
      seatsAvailable: 3,
    });

    const res = await request(app.getHttpServer())
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ tickets: 3 })
      .expect(201);

    const body = res.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(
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
      ].sort(),
    );
    expect(body.userId).toBe(user.id);
    expect(body.eventId).toBe(event.id);
    expect(body.tickets).toBe(3);
    expect(body.unitPricePaise).toBe(150_000);
    expect(body.totalPricePaise).toBe(450_000);
    expect(body.status).toBe('CONFIRMED');
    expect(body.cancelledAt).toBeNull();
    expect(body.cancellationReason).toBeNull();
    expect(body.cancelledById).toBeNull();
    expect(body.user).toBeUndefined();
    expect(body.event).toBeUndefined();

    const updatedEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(updatedEvent!.seatsAvailable).toBe(0);
    expect(updatedEvent!.totalSeats).toBe(10);

    const persistedBooking = await prisma.booking.findUnique({
      where: { id: body.id as string },
    });
    expect(persistedBooking).not.toBeNull();
    expect(persistedBooking!.status).toBe('CONFIRMED');
    expect(persistedBooking!.totalPricePaise).toBe(450_000);
  });

  it('I3b: supports free events (ticketPricePaise = 0, totalPricePaise = 0)', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'free@example.com',
    );
    const event = await seedEvent({
      ticketPricePaise: 0,
      totalSeats: 10,
      seatsAvailable: 10,
    });

    const res = await request(app.getHttpServer())
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ tickets: 2 })
      .expect(201);

    const body = res.body as Record<string, unknown>;
    expect(body.unitPricePaise).toBe(0);
    expect(body.totalPricePaise).toBe(0);
  });

  it('I4: rejects booking when tickets exceed seatsAvailable with 409 and leaves DB unchanged', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 2 });

    await request(app.getHttpServer())
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ tickets: 3 })
      .expect(409);

    const unchanged = await prisma.event.findUnique({ where: { id: event.id } });
    expect(unchanged!.seatsAvailable).toBe(2);
    expect(await prisma.booking.count()).toBe(0);
  });

  it('I5a: rejects booking on past event with 409 and leaves DB unchanged', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );
    const pastEvent = await seedEvent({
      dateTime: new Date(Date.now() - 60_000),
      totalSeats: 10,
      seatsAvailable: 10,
    });

    await request(app.getHttpServer())
      .post(`/api/events/${pastEvent.id}/book`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ tickets: 1 })
      .expect(409);

    const unchanged = await prisma.event.findUnique({
      where: { id: pastEvent.id },
    });
    expect(unchanged!.seatsAvailable).toBe(10);
    expect(await prisma.booking.count()).toBe(0);
  });

  it('I5b: rejects booking on CANCELLED event with 409 and leaves DB unchanged', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );
    const cancelled = await seedEvent({
      status: 'CANCELLED',
      totalSeats: 10,
      seatsAvailable: 10,
    });

    await request(app.getHttpServer())
      .post(`/api/events/${cancelled.id}/book`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ tickets: 1 })
      .expect(409);

    const unchanged = await prisma.event.findUnique({
      where: { id: cancelled.id },
    });
    expect(unchanged!.seatsAvailable).toBe(10);
    expect(await prisma.booking.count()).toBe(0);
  });

  it.each([
    ['missing tickets ({})', {}],
    ['zero (0)', { tickets: 0 }],
    ['negative (-1)', { tickets: -1 }],
    ['decimal (1.5)', { tickets: 1.5 }],
    ['string ("2")', { tickets: '2' }],
    ['null', { tickets: null }],
    ['above per-booking limit (201)', { tickets: 201 }],
    ['mass-assignment totalPricePaise', { tickets: 2, totalPricePaise: 0 }],
  ])(
    'I6: rejects invalid payload (%s) with 400 and leaves DB unchanged',
    async (_label, payload) => {
      const { token: userToken } = await seedUserAndToken(
        'USER',
        'user@example.com',
      );
      const event = await seedEvent({ totalSeats: 300, seatsAvailable: 300 });

      await request(app.getHttpServer())
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .send(payload)
        .expect(400);

      const unchanged = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(unchanged!.seatsAvailable).toBe(300);
      expect(await prisma.booking.count()).toBe(0);
    },
  );

  it('I7: rolls back Event.seatsAvailable decrement when Booking_userId_fkey fails (missing User row)', async () => {
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 10 });
    const ghostUserToken = await jwtService.signAsync({
      sub: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      email: 'ghost-buyer@example.com',
      role: 'USER',
    });

    const res = await request(app.getHttpServer())
      .post(`/api/events/${event.id}/book`)
      .set('Authorization', `Bearer ${ghostUserToken}`)
      .send({ tickets: 3 });

    expect(res.status).toBe(500);

    const rolledBackEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(rolledBackEvent!.seatsAvailable).toBe(10);
    expect(await prisma.booking.count()).toBe(0);
  });

  it('I8a: serializes concurrent bookings across insufficient-seat boundary (one 201, one 409, zero oversell)', async () => {
    const { token: user1Token } = await seedUserAndToken(
      'USER',
      'u1@example.com',
    );
    const { token: user2Token } = await seedUserAndToken(
      'USER',
      'u2@example.com',
    );
    const event = await seedEvent({ totalSeats: 5, seatsAvailable: 5 });

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ tickets: 3 }),
      request(app.getHttpServer())
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user2Token}`)
        .send({ tickets: 3 }),
    ]);

    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([201, 409]);

    const finalEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(finalEvent!.seatsAvailable).toBe(2);
    expect(
      await prisma.booking.count({
        where: { eventId: event.id, status: 'CONFIRMED' },
      }),
    ).toBe(1);
  });

  it('I8b: serializes concurrent valid bookings without lost seat decrements', async () => {
    const { token: user1Token } = await seedUserAndToken(
      'USER',
      'u1@example.com',
    );
    const { token: user2Token } = await seedUserAndToken(
      'USER',
      'u2@example.com',
    );
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 10 });

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ tickets: 3 }),
      request(app.getHttpServer())
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user2Token}`)
        .send({ tickets: 4 }),
    ]);

    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);

    const finalEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(finalEvent!.seatsAvailable).toBe(3);
    expect(
      await prisma.booking.count({
        where: { eventId: event.id, status: 'CONFIRMED' },
      }),
    ).toBe(2);
  });
});
