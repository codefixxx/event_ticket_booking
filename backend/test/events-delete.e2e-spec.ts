import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('DELETE /api/events/:id (Integration)', () => {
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

  const seedEvent = (overrides: Record<string, unknown> = {}) =>
    prisma.event.create({
      data: {
        eventCode: 'DEL-EVT-1',
        name: 'Delete Test Event',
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
  });

  afterAll(async () => {
    await app.close();
  });

  it('I1: rejects unauthenticated (401) and USER role (403) without modifying Event', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );
    const event = await seedEvent();

    await request(app.getHttpServer())
      .delete(`/api/events/${event.id}`)
      .expect(401);

    await request(app.getHttpServer())
      .delete(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);

    const unchanged = await prisma.event.findUnique({ where: { id: event.id } });
    expect(unchanged).not.toBeNull();
    expect(unchanged!.status).toBe('ACTIVE');
  });

  it('I2: returns 400 on invalid UUID and 404 on missing event', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );

    await request(app.getHttpServer())
      .delete('/api/events/not-a-uuid')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);

    await request(app.getHttpServer())
      .delete('/api/events/99999999-9999-4999-8999-999999999999')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
  });

  it('I3: hard-deletes event with 0 bookings, cascades EventChangeHistory, and frees eventCode', async () => {
    const { user: admin, token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const event = await seedEvent({ eventCode: 'REUSE-CODE' });
    await prisma.eventChangeHistory.create({
      data: {
        eventId: event.id,
        previousDateTime: futureDate(3),
        newDateTime: futureDate(5),
        changedById: admin.id,
      },
    });

    await request(app.getHttpServer())
      .delete(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(await prisma.event.findUnique({ where: { id: event.id } })).toBeNull();
    expect(await prisma.eventChangeHistory.count()).toBe(0);

    // eventCode is freed and can be reused
    await request(app.getHttpServer())
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'REUSE-CODE',
        name: 'Reused Event',
        venue: 'New Hall',
        category: 'CONFERENCE',
        dateTime: futureDate(7).toISOString(),
        ticketPricePaise: 50_000,
        totalSeats: 20,
      })
      .expect(201);
  });

  it('I4: soft-cancels event with CONFIRMED bookings, marks bookings EVENT_CANCELLED, restores seats, preserves prices, and keeps eventCode reserved', async () => {
    const { user: admin, token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const { user: buyer } = await seedUserAndToken('USER', 'buyer@example.com');
    const event = await seedEvent({
      eventCode: 'RESERVED-1',
      totalSeats: 10,
      seatsAvailable: 7,
    });
    const booking = await prisma.booking.create({
      data: {
        userId: buyer.id,
        eventId: event.id,
        tickets: 3,
        unitPricePaise: 100_000,
        totalPricePaise: 300_000,
        status: 'CONFIRMED',
      },
    });

    await request(app.getHttpServer())
      .delete(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const updatedEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(updatedEvent!.status).toBe('CANCELLED');
    expect(updatedEvent!.seatsAvailable).toBe(10);

    const updatedBooking = await prisma.booking.findUnique({
      where: { id: booking.id },
    });
    expect(updatedBooking!.status).toBe('CANCELLED');
    expect(updatedBooking!.cancellationReason).toBe('EVENT_CANCELLED');
    expect(updatedBooking!.cancelledById).toBe(admin.id);
    expect(updatedBooking!.cancelledAt).not.toBeNull();
    expect(updatedBooking!.unitPricePaise).toBe(100_000);
    expect(updatedBooking!.totalPricePaise).toBe(300_000);

    // eventCode remains reserved while CANCELLED
    await request(app.getHttpServer())
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'RESERVED-1',
        name: 'Duplicate Code',
        venue: 'Main Hall',
        category: 'CONCERT',
        dateTime: futureDate(8).toISOString(),
        ticketPricePaise: 100_000,
        totalSeats: 10,
      })
      .expect(409);
  });

  it('I5: restores only CONFIRMED booking seats and preserves pre-existing CANCELLED booking metadata', async () => {
    const { user: admin, token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const { user: buyer } = await seedUserAndToken('USER', 'buyer@example.com');
    const event = await seedEvent({
      totalSeats: 10,
      seatsAvailable: 8,
    });

    const originalCancelledAt = new Date(Date.now() - 3_600_000);
    const priorCancelled = await prisma.booking.create({
      data: {
        userId: buyer.id,
        eventId: event.id,
        tickets: 1,
        unitPricePaise: 100_000,
        totalPricePaise: 100_000,
        status: 'CANCELLED',
        cancelledAt: originalCancelledAt,
        cancellationReason: 'USER_REQUEST',
        cancelledById: buyer.id,
      },
    });
    const confirmed = await prisma.booking.create({
      data: {
        userId: buyer.id,
        eventId: event.id,
        tickets: 2,
        unitPricePaise: 100_000,
        totalPricePaise: 200_000,
        status: 'CONFIRMED',
      },
    });

    await request(app.getHttpServer())
      .delete(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const updatedEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(updatedEvent!.status).toBe('CANCELLED');
    expect(updatedEvent!.seatsAvailable).toBe(10); // 8 + 2 = 10 (never double-restores priorCancelled's 1)

    const unchangedPrior = await prisma.booking.findUnique({
      where: { id: priorCancelled.id },
    });
    expect(unchangedPrior!.cancellationReason).toBe('USER_REQUEST');
    expect(unchangedPrior!.cancelledById).toBe(buyer.id);
    expect(unchangedPrior!.cancelledAt!.getTime()).toBe(
      originalCancelledAt.getTime(),
    );

    const updatedConfirmed = await prisma.booking.findUnique({
      where: { id: confirmed.id },
    });
    expect(updatedConfirmed!.status).toBe('CANCELLED');
    expect(updatedConfirmed!.cancellationReason).toBe('EVENT_CANCELLED');
    expect(updatedConfirmed!.cancelledById).toBe(admin.id);
  });

  it('I6: soft-cancels (does not hard-delete) event that has only pre-existing CANCELLED bookings', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const { user: buyer } = await seedUserAndToken('USER', 'buyer@example.com');
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 10 });
    await prisma.booking.create({
      data: {
        userId: buyer.id,
        eventId: event.id,
        tickets: 2,
        unitPricePaise: 100_000,
        totalPricePaise: 200_000,
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancellationReason: 'USER_REQUEST',
        cancelledById: buyer.id,
      },
    });

    await request(app.getHttpServer())
      .delete(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const updatedEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(updatedEvent).not.toBeNull();
    expect(updatedEvent!.status).toBe('CANCELLED');
    expect(updatedEvent!.seatsAvailable).toBe(10);
    expect(await prisma.booking.count({ where: { eventId: event.id } })).toBe(
      1,
    );
  });

  it('I7: rejects DELETE on already-CANCELLED event with 409 Conflict', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const { user: buyer } = await seedUserAndToken('USER', 'buyer@example.com');
    const event = await seedEvent({
      status: 'CANCELLED',
      totalSeats: 10,
      seatsAvailable: 10,
    });
    await prisma.booking.create({
      data: {
        userId: buyer.id,
        eventId: event.id,
        tickets: 1,
        unitPricePaise: 100_000,
        totalPricePaise: 100_000,
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancellationReason: 'EVENT_CANCELLED',
        cancelledById: buyer.id,
      },
    });

    await request(app.getHttpServer())
      .delete(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);

    const stillCancelled = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(stillCancelled!.status).toBe('CANCELLED');
    expect(stillCancelled!.seatsAvailable).toBe(10);
  });

  it('I8: rolls back Event.status and Booking updates when Booking_cancelledById_fkey fails (missing User row)', async () => {
    const { user: buyer } = await seedUserAndToken('USER', 'buyer@example.com');
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 7 });
    const booking = await prisma.booking.create({
      data: {
        userId: buyer.id,
        eventId: event.id,
        tickets: 3,
        unitPricePaise: 100_000,
        totalPricePaise: 300_000,
        status: 'CONFIRMED',
      },
    });

    const ghostAdminToken = await jwtService.signAsync({
      sub: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      email: 'ghost@example.com',
      role: 'ADMIN',
    });

    const res = await request(app.getHttpServer())
      .delete(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${ghostAdminToken}`);

    expect(res.status).toBe(500);

    const rolledBackEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    const rolledBackBooking = await prisma.booking.findUnique({
      where: { id: booking.id },
    });
    expect(rolledBackEvent!.status).toBe('ACTIVE');
    expect(rolledBackEvent!.seatsAvailable).toBe(7);
    expect(rolledBackBooking!.status).toBe('CONFIRMED');
    expect(rolledBackBooking!.cancelledById).toBeNull();
  });

  it('I9: serializes concurrent DELETE requests on the same event (one 200, one 409, seats restored once)', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const { user: buyer } = await seedUserAndToken('USER', 'buyer@example.com');
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 6 });
    const booking = await prisma.booking.create({
      data: {
        userId: buyer.id,
        eventId: event.id,
        tickets: 4,
        unitPricePaise: 100_000,
        totalPricePaise: 400_000,
        status: 'CONFIRMED',
      },
    });

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .delete(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${adminToken}`),
      request(app.getHttpServer())
        .delete(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${adminToken}`),
    ]);

    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 409]);

    const finalEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    const finalBooking = await prisma.booking.findUnique({
      where: { id: booking.id },
    });
    expect(finalEvent!.status).toBe('CANCELLED');
    expect(finalEvent!.seatsAvailable).toBe(10);
    expect(finalBooking!.status).toBe('CANCELLED');
  });
});
