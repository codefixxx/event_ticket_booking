import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('POST /api/bookings/:id/cancel (Integration)', () => {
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
        eventCode: `CAN-EVT-${codeSeq}`,
        name: `Cancel Booking Event ${codeSeq}`,
        venue: 'Main Hall',
        category: 'CONCERT',
        dateTime: futureDate(5),
        ticketPricePaise: 150_000,
        totalSeats: 10,
        seatsAvailable: 7,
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

  it('I1a: rejects unauthenticated POST /api/bookings/:id/cancel with 401 without modifying DB', async () => {
    const { user } = await seedUserAndToken('USER', 'owner@example.com');
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 7 });
    const booking = await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: event.id,
        tickets: 3,
        unitPricePaise: 150_000,
        totalPricePaise: 450_000,
        status: 'CONFIRMED',
      },
    });

    await request(app.getHttpServer())
      .post(`/api/bookings/${booking.id}/cancel`)
      .expect(401);

    const unchangedBooking = await prisma.booking.findUnique({
      where: { id: booking.id },
    });
    const unchangedEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(unchangedBooking!.status).toBe('CONFIRMED');
    expect(unchangedEvent!.seatsAvailable).toBe(7);
  });

  it('I1b: forbids another USER (403) and forbids ADMIN cancelling another user booking (403)', async () => {
    const { user: owner } = await seedUserAndToken('USER', 'owner@example.com');
    const { token: otherUserToken } = await seedUserAndToken(
      'USER',
      'other@example.com',
    );
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 7 });
    const booking = await prisma.booking.create({
      data: {
        userId: owner.id,
        eventId: event.id,
        tickets: 3,
        unitPricePaise: 150_000,
        totalPricePaise: 450_000,
        status: 'CONFIRMED',
      },
    });

    await request(app.getHttpServer())
      .post(`/api/bookings/${booking.id}/cancel`)
      .set('Authorization', `Bearer ${otherUserToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/bookings/${booking.id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);

    const unchangedBooking = await prisma.booking.findUnique({
      where: { id: booking.id },
    });
    const unchangedEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(unchangedBooking!.status).toBe('CONFIRMED');
    expect(unchangedEvent!.seatsAvailable).toBe(7);
  });

  it('I1c: allows ADMIN to cancel their own booking with 200', async () => {
    const { user: admin, token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 8 });
    const booking = await prisma.booking.create({
      data: {
        userId: admin.id,
        eventId: event.id,
        tickets: 2,
        unitPricePaise: 150_000,
        totalPricePaise: 300_000,
        status: 'CONFIRMED',
      },
    });

    await request(app.getHttpServer())
      .post(`/api/bookings/${booking.id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
  });

  it('I2a: returns 400 on invalid UUID', async () => {
    const { token } = await seedUserAndToken('USER', 'user@example.com');

    await request(app.getHttpServer())
      .post('/api/bookings/not-a-uuid/cancel')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
  });

  it('I2b: returns 404 Booking not found on nonexistent UUID', async () => {
    const { token } = await seedUserAndToken('USER', 'user@example.com');

    const res = await request(app.getHttpServer())
      .post('/api/bookings/99999999-9999-4999-8999-999999999999/cancel')
      .set('Authorization', `Bearer ${token}`)
      .expect(404);

    expect((res.body as { message?: string }).message).toBe('Booking not found');
  });

  it('I3: cancels CONFIRMED booking for future event, restores seatsAvailable, preserves price snapshots, and returns scalar Booking fields', async () => {
    const { user, token } = await seedUserAndToken('USER', 'owner@example.com');
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 7 });
    const booking = await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: event.id,
        tickets: 3,
        unitPricePaise: 150_000,
        totalPricePaise: 450_000,
        status: 'CONFIRMED',
      },
    });

    const res = await request(app.getHttpServer())
      .post(`/api/bookings/${booking.id}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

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
    expect(body.id).toBe(booking.id);
    expect(body.status).toBe('CANCELLED');
    expect(body.cancellationReason).toBe('USER_REQUEST');
    expect(body.cancelledById).toBe(user.id);
    expect(body.cancelledAt).not.toBeNull();
    expect(body.unitPricePaise).toBe(150_000);
    expect(body.totalPricePaise).toBe(450_000);

    const updatedEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(updatedEvent!.seatsAvailable).toBe(10);

    const updatedBooking = await prisma.booking.findUnique({
      where: { id: booking.id },
    });
    expect(updatedBooking!.status).toBe('CANCELLED');
    expect(updatedBooking!.cancellationReason).toBe('USER_REQUEST');
    expect(updatedBooking!.cancelledById).toBe(user.id);
    expect(updatedBooking!.cancelledAt).not.toBeNull();
  });

  it('I4: rejects cancelling an already-CANCELLED booking with 409 without restoring seats twice', async () => {
    const { user, token } = await seedUserAndToken('USER', 'owner@example.com');
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 10 });
    const booking = await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: event.id,
        tickets: 3,
        unitPricePaise: 150_000,
        totalPricePaise: 450_000,
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancellationReason: 'USER_REQUEST',
        cancelledById: user.id,
      },
    });

    await request(app.getHttpServer())
      .post(`/api/bookings/${booking.id}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);

    const unchangedEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(unchangedEvent!.seatsAvailable).toBe(10);
  });

  it('I5: rejects cancelling after event has started (dateTime in past) with 409 and leaves DB unchanged', async () => {
    const { user, token } = await seedUserAndToken('USER', 'owner@example.com');
    const pastEvent = await seedEvent({
      dateTime: new Date(Date.now() - 60_000),
      totalSeats: 10,
      seatsAvailable: 7,
    });
    const booking = await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: pastEvent.id,
        tickets: 3,
        unitPricePaise: 150_000,
        totalPricePaise: 450_000,
        status: 'CONFIRMED',
      },
    });

    await request(app.getHttpServer())
      .post(`/api/bookings/${booking.id}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);

    const unchangedBooking = await prisma.booking.findUnique({
      where: { id: booking.id },
    });
    const unchangedEvent = await prisma.event.findUnique({
      where: { id: pastEvent.id },
    });
    expect(unchangedBooking!.status).toBe('CONFIRMED');
    expect(unchangedEvent!.seatsAvailable).toBe(7);
  });

  it('I6: uses rescheduled event.dateTime when checking cancellation cutoff', async () => {
    const { user, token } = await seedUserAndToken('USER', 'owner@example.com');
    const event = await seedEvent({
      dateTime: new Date(Date.now() - 60_000),
      totalSeats: 10,
      seatsAvailable: 8,
    });
    const booking = await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: event.id,
        tickets: 2,
        unitPricePaise: 150_000,
        totalPricePaise: 300_000,
        status: 'CONFIRMED',
      },
    });

    // Reschedule event into the future -> cancellation is now allowed
    await prisma.event.update({
      where: { id: event.id },
      data: { dateTime: futureDate(3) },
    });

    await request(app.getHttpServer())
      .post(`/api/bookings/${booking.id}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const updatedEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(updatedEvent!.seatsAvailable).toBe(10);
  });

  it('I7: rolls back Booking cancellation when chk_event_seats_available_bounds fails on seat restoration', async () => {
    const { user, token } = await seedUserAndToken('USER', 'owner@example.com');
    // totalSeats=10, seatsAvailable=9, booking.tickets=3 -> 9 + 3 = 12 > 10 violates CHECK
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 9 });
    const booking = await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: event.id,
        tickets: 3,
        unitPricePaise: 150_000,
        totalPricePaise: 450_000,
        status: 'CONFIRMED',
      },
    });

    const res = await request(app.getHttpServer())
      .post(`/api/bookings/${booking.id}/cancel`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(500);

    const rolledBackBooking = await prisma.booking.findUnique({
      where: { id: booking.id },
    });
    const rolledBackEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    expect(rolledBackBooking!.status).toBe('CONFIRMED');
    expect(rolledBackBooking!.cancelledAt).toBeNull();
    expect(rolledBackBooking!.cancellationReason).toBeNull();
    expect(rolledBackBooking!.cancelledById).toBeNull();
    expect(rolledBackEvent!.seatsAvailable).toBe(9);
  });

  it('I8: serializes concurrent cancel requests on the same booking (one 200, one 409, seats restored once)', async () => {
    const { user, token } = await seedUserAndToken('USER', 'owner@example.com');
    const event = await seedEvent({ totalSeats: 10, seatsAvailable: 6 });
    const booking = await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: event.id,
        tickets: 4,
        unitPricePaise: 150_000,
        totalPricePaise: 600_000,
        status: 'CONFIRMED',
      },
    });

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${token}`),
      request(app.getHttpServer())
        .post(`/api/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${token}`),
    ]);

    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 409]);

    const finalEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    const finalBooking = await prisma.booking.findUnique({
      where: { id: booking.id },
    });
    expect(finalEvent!.seatsAvailable).toBe(10);
    expect(finalBooking!.status).toBe('CANCELLED');
  });
});
