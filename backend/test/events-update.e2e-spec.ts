import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('PUT /api/events/:id (Integration)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwtService: JwtService;
  let userToken: string;

  const futureDate = (daysAhead = 1) =>
    new Date(Date.now() + daysAhead * 86_400_000);

  const seedAdminAndToken = async () => {
    const admin = await prisma.user.create({
      data: {
        name: 'Admin User',
        email: 'admin@example.com',
        passwordHash: 'hashed',
        role: 'ADMIN',
      },
    });
    const token = await jwtService.signAsync({
      sub: admin.id,
      email: admin.email,
      role: 'ADMIN',
    });
    return { admin, token };
  };

  const seedEvent = (overrides: Record<string, unknown> = {}) =>
    prisma.event.create({
      data: {
        eventCode: 'EVT-1',
        name: 'Initial Event',
        venue: 'Initial Venue',
        category: 'CONCERT',
        dateTime: futureDate(5),
        ticketPricePaise: 100_000,
        totalSeats: 100,
        seatsAvailable: 50,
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

    userToken = await jwtService.signAsync({
      sub: '11111111-1111-1111-1111-111111111111',
      email: 'user@example.com',
      role: 'USER',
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

  it('I1: rejects unauthenticated (401) and USER role (403) without modifying Event or history', async () => {
    const event = await seedEvent();

    await request(app.getHttpServer())
      .put(`/api/events/${event.id}`)
      .send({ name: 'Hacked' })
      .expect(401);

    await request(app.getHttpServer())
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ name: 'Hacked' })
      .expect(403);

    const unchanged = await prisma.event.findUnique({ where: { id: event.id } });
    expect(unchanged!.name).toBe('Initial Event');
    expect(await prisma.eventChangeHistory.count()).toBe(0);
  });

  it('I2: returns 400 on invalid UUID and 404 on missing event', async () => {
    const { token: adminToken } = await seedAdminAndToken();

    await request(app.getHttpServer())
      .put('/api/events/not-a-uuid')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'New Name' })
      .expect(400);

    await request(app.getHttpServer())
      .put('/api/events/99999999-9999-4999-8999-999999999999')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'New Name' })
      .expect(404);
  });

  it('I3: performs partial update (name, venue, category) with trim and writes 0 history rows', async () => {
    const { token: adminToken } = await seedAdminAndToken();
    const event = await seedEvent();

    const res = await request(app.getHttpServer())
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: '  Updated Name  ',
        venue: '  Updated Hall  ',
        category: 'SPORTS',
      })
      .expect(200);

    expect(res.body.name).toBe('Updated Name');
    expect(res.body.venue).toBe('Updated Hall');
    expect(res.body.category).toBe('SPORTS');
    expect(res.body.seatsAvailable).toBe(50);

    const saved = await prisma.event.findUnique({ where: { id: event.id } });
    expect(saved!.name).toBe('Updated Name');
    expect(saved!.venue).toBe('Updated Hall');
    expect(saved!.category).toBe('SPORTS');
    expect(await prisma.eventChangeHistory.count()).toBe(0);
  });

  it('I4: allows keeping the event own normalized eventCode without self-conflict', async () => {
    const { token: adminToken } = await seedAdminAndToken();
    const event = await seedEvent({ eventCode: 'EVT-1' });

    const res = await request(app.getHttpServer())
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ eventCode: '  evt-1  ', name: 'Renamed Same Code' })
      .expect(200);

    expect(res.body.eventCode).toBe('EVT-1');
    expect(res.body.name).toBe('Renamed Same Code');
  });

  it('I5: rejects duplicate normalized eventCode against both ACTIVE and CANCELLED events with 409', async () => {
    const { token: adminToken } = await seedAdminAndToken();
    const e1 = await seedEvent({ eventCode: 'EVT-1' });
    await seedEvent({ eventCode: 'EVT-ACTIVE', status: 'ACTIVE' });
    await seedEvent({ eventCode: 'EVT-CANCELLED', status: 'CANCELLED' });

    await request(app.getHttpServer())
      .put(`/api/events/${e1.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ eventCode: '  evt-active  ' })
      .expect(409);

    await request(app.getHttpServer())
      .put(`/api/events/${e1.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ eventCode: '  evt-cancelled  ' })
      .expect(409);

    const saved = await prisma.event.findUnique({ where: { id: e1.id } });
    expect(saved!.eventCode).toBe('EVT-1');
    expect(await prisma.eventChangeHistory.count()).toBe(0);
  });

  it('I6: allows ticketPricePaise update with CONFIRMED bookings and preserves booking unitPricePaise and totalPricePaise', async () => {
    const { admin, token: adminToken } = await seedAdminAndToken();
    const event = await seedEvent({ ticketPricePaise: 100_000 });
    const booking = await prisma.booking.create({
      data: {
        userId: admin.id,
        eventId: event.id,
        tickets: 2,
        unitPricePaise: 100_000,
        totalPricePaise: 200_000,
        status: 'CONFIRMED',
      },
    });

    const res = await request(app.getHttpServer())
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ticketPricePaise: 180_000 })
      .expect(200);

    expect(res.body.ticketPricePaise).toBe(180_000);

    const updatedBooking = await prisma.booking.findUnique({
      where: { id: booking.id },
    });
    expect(updatedBooking!.unitPricePaise).toBe(100_000);
    expect(updatedBooking!.totalPricePaise).toBe(200_000);
    expect(await prisma.eventChangeHistory.count()).toBe(0);
  });

  it('I7: allows multiple reschedules with CONFIRMED bookings and builds exact chronological EventChangeHistory chain', async () => {
    const { admin, token: adminToken } = await seedAdminAndToken();
    const t0 = futureDate(5);
    const t1 = futureDate(10);
    const t2 = futureDate(15);
    const event = await seedEvent({ dateTime: t0 });

    await prisma.booking.create({
      data: {
        userId: admin.id,
        eventId: event.id,
        tickets: 1,
        unitPricePaise: 100_000,
        totalPricePaise: 100_000,
        status: 'CONFIRMED',
      },
    });

    await request(app.getHttpServer())
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ dateTime: t1.toISOString() })
      .expect(200);

    await request(app.getHttpServer())
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ dateTime: t2.toISOString() })
      .expect(200);

    const updated = await prisma.event.findUnique({ where: { id: event.id } });
    expect(updated!.dateTime.getTime()).toBe(t2.getTime());

    const history = await prisma.eventChangeHistory.findMany({
      where: { eventId: event.id },
      orderBy: { changedAt: 'asc' },
    });
    expect(history).toHaveLength(2);
    expect(history[0].previousDateTime.getTime()).toBe(t0.getTime());
    expect(history[0].newDateTime.getTime()).toBe(t1.getTime());
    expect(history[0].changedById).toBe(admin.id);
    expect(history[1].previousDateTime.getTime()).toBe(t1.getTime());
    expect(history[1].newDateTime.getTime()).toBe(t2.getTime());
    expect(history[1].changedById).toBe(admin.id);
  });

  it('I8: does not write EventChangeHistory when dateTime matches existing dateTime', async () => {
    const { token: adminToken } = await seedAdminAndToken();
    const t0 = futureDate(5);
    const event = await seedEvent({ dateTime: t0 });

    await request(app.getHttpServer())
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ dateTime: t0.toISOString() })
      .expect(200);

    expect(await prisma.eventChangeHistory.count()).toBe(0);
  });

  it('I9: rejects past dateTime with 400 without modifying Event or history', async () => {
    const { token: adminToken } = await seedAdminAndToken();
    const t0 = futureDate(5);
    const event = await seedEvent({ dateTime: t0 });

    await request(app.getHttpServer())
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ dateTime: new Date(Date.now() - 60_000).toISOString() })
      .expect(400);

    const saved = await prisma.event.findUnique({ where: { id: event.id } });
    expect(saved!.dateTime.getTime()).toBe(t0.getTime());
    expect(await prisma.eventChangeHistory.count()).toBe(0);
  });

  it('I10: allows non-date updates on an already-past ACTIVE event without touching dateTime', async () => {
    const { token: adminToken } = await seedAdminAndToken();
    const pastDate = new Date(Date.now() - 86_400_000);
    const event = await seedEvent({ dateTime: pastDate });

    await request(app.getHttpServer())
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Past Event Edited', ticketPricePaise: 50_000 })
      .expect(200);

    const saved = await prisma.event.findUnique({ where: { id: event.id } });
    expect(saved!.name).toBe('Past Event Edited');
    expect(saved!.ticketPricePaise).toBe(50_000);
    expect(saved!.dateTime.getTime()).toBe(pastDate.getTime());
    expect(await prisma.eventChangeHistory.count()).toBe(0);
  });

  it('I11: rejects updating a CANCELLED event with 409 Conflict', async () => {
    const { token: adminToken } = await seedAdminAndToken();
    const event = await seedEvent({ status: 'CANCELLED' });

    await request(app.getHttpServer())
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Should Fail' })
      .expect(409);

    const saved = await prisma.event.findUnique({ where: { id: event.id } });
    expect(saved!.name).toBe('Initial Event');
  });

  it('I12: rejects empty {} body and forbidden fields (seatsAvailable, totalSeats) with 400', async () => {
    const { token: adminToken } = await seedAdminAndToken();
    const event = await seedEvent();

    await request(app.getHttpServer())
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(400);

    await request(app.getHttpServer())
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seatsAvailable: 99 })
      .expect(400);

    await request(app.getHttpServer())
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ totalSeats: 999 })
      .expect(400);

    const saved = await prisma.event.findUnique({ where: { id: event.id } });
    expect(saved!.seatsAvailable).toBe(50);
    expect(saved!.totalSeats).toBe(100);
  });

  it('I13: rolls back Event.dateTime if EventChangeHistory insert fails inside transaction (missing User FK)', async () => {
    const t0 = futureDate(5);
    const t1 = futureDate(10);
    const event = await seedEvent({ dateTime: t0 });

    const missingAdminToken = await jwtService.signAsync({
      sub: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      email: 'ghost-admin@example.com',
      role: 'ADMIN',
    });

    const res = await request(app.getHttpServer())
      .put(`/api/events/${event.id}`)
      .set('Authorization', `Bearer ${missingAdminToken}`)
      .send({ dateTime: t1.toISOString() });

    expect(res.status).toBe(500);
    const saved = await prisma.event.findUnique({ where: { id: event.id } });
    expect(saved!.dateTime.getTime()).toBe(t0.getTime());
    expect(await prisma.eventChangeHistory.count()).toBe(0);
  });

  it('I14: serializes concurrent reschedules on the same event so EventChangeHistory forms a valid linked chain', async () => {
    const { token: adminToken } = await seedAdminAndToken();
    const t0 = futureDate(5);
    const t1 = futureDate(10);
    const t2 = futureDate(15);
    const event = await seedEvent({ dateTime: t0 });

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .put(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ dateTime: t1.toISOString() }),
      request(app.getHttpServer())
        .put(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ dateTime: t2.toISOString() }),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    const finalEvent = await prisma.event.findUnique({
      where: { id: event.id },
    });
    const history = await prisma.eventChangeHistory.findMany({
      where: { eventId: event.id },
      orderBy: { changedAt: 'asc' },
    });

    expect(history).toHaveLength(2);
    expect(history[0].previousDateTime.getTime()).toBe(t0.getTime());
    expect(history[1].previousDateTime.getTime()).toBe(
      history[0].newDateTime.getTime(),
    );
    expect(history[1].newDateTime.getTime()).toBe(
      finalEvent!.dateTime.getTime(),
    );
  });
});
