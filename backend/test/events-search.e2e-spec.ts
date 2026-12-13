import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('GET /api/events/search (Integration)', () => {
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
        eventCode: `SRCH-EVT-${codeSeq}`,
        name: `Search Test Event ${codeSeq}`,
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

  it('I1a: rejects unauthenticated GET /api/events/search with 401', async () => {
    await request(app.getHttpServer()).get('/api/events/search').expect(401);
  });

  it('I1b: allows authenticated USER on GET /api/events/search with 200', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    await request(app.getHttpServer())
      .get('/api/events/search')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
  });

  it('I1c: allows authenticated ADMIN on GET /api/events/search with 200', async () => {
    const { token: adminToken } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );

    await request(app.getHttpServer())
      .get('/api/events/search')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
  });

  it('I2: defaults to upcoming ACTIVE events (including sold-out) ordered by dateTime ASC, id ASC, excluding past and CANCELLED', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    const sharedDate = futureDate(3);
    const tieHigh = await seedEvent({
      id: '00000000-0000-4000-8000-000000000002',
      eventCode: 'SRCH-TIE-2',
      dateTime: sharedDate,
      seatsAvailable: 0,
    });
    const tieLow = await seedEvent({
      id: '00000000-0000-4000-8000-000000000001',
      eventCode: 'SRCH-TIE-1',
      dateTime: sharedDate,
    });
    const earliest = await seedEvent({
      eventCode: 'SRCH-EARLY',
      dateTime: futureDate(1),
    });
    await seedEvent({
      eventCode: 'SRCH-PAST',
      dateTime: pastDate(1),
      status: 'ACTIVE',
    });
    await seedEvent({
      eventCode: 'SRCH-CANCELLED',
      dateTime: futureDate(2),
      status: 'CANCELLED',
    });

    const res = await request(app.getHttpServer())
      .get('/api/events/search')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);

    const items = res.body as Array<{ id: string; seatsAvailable: number }>;
    expect(items.map((e) => e.id)).toEqual([earliest.id, tieLow.id, tieHigh.id]);
    expect(items[2].seatsAvailable).toBe(0);
  });

  it('I3a: filters name with partial case-insensitive matching and returns [] on non-match', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    const rock = await seedEvent({
      name: 'Indie Rock Night',
      venue: 'Grand Symphony Hall',
    });
    await seedEvent({
      name: 'Evening Jazz',
      venue: 'Blue Note Club',
    });

    const byName = await request(app.getHttpServer())
      .get('/api/events/search?name=rOcK')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    expect((byName.body as Array<{ id: string }>).map((e) => e.id)).toEqual([
      rock.id,
    ]);

    const noMatch = await request(app.getHttpServer())
      .get('/api/events/search?name=NonExistentFestival')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    expect(noMatch.body).toEqual([]);
  });

  it('I3b: filters venue with partial case-insensitive matching and returns [] on non-match', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    await seedEvent({
      name: 'Indie Rock Night',
      venue: 'Grand Symphony Hall',
    });
    const jazz = await seedEvent({
      name: 'Evening Jazz',
      venue: 'Blue Note Club',
    });

    const byVenue = await request(app.getHttpServer())
      .get('/api/events/search?venue=blue%20note')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    expect((byVenue.body as Array<{ id: string }>).map((e) => e.id)).toEqual([
      jazz.id,
    ]);

    const noMatch = await request(app.getHttpServer())
      .get('/api/events/search?venue=UnknownArena')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    expect(noMatch.body).toEqual([]);
  });

  it('I4: filters category by exact EventCategory enum match', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    const conf = await seedEvent({ category: 'CONFERENCE' });
    await seedEvent({ category: 'CONCERT' });
    await seedEvent({ category: 'SPORTS' });

    const res = await request(app.getHttpServer())
      .get('/api/events/search?category=CONFERENCE')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);

    expect((res.body as Array<{ id: string }>).map((e) => e.id)).toEqual([
      conf.id,
    ]);
  });

  it('I5: filters inclusive date range [from, to], clamps to dateTime >= now, and returns [] when to is in the past', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    await seedEvent({ eventCode: 'D-PAST', dateTime: pastDate(2) });
    const d2 = futureDate(2);
    const d4 = futureDate(4);
    const d6 = futureDate(6);

    const evt2 = await seedEvent({ eventCode: 'D-2', dateTime: d2 });
    const evt4 = await seedEvent({ eventCode: 'D-4', dateTime: d4 });
    await seedEvent({ eventCode: 'D-6', dateTime: d6 });

    // Inclusive [d2, d4] matches both exact endpoints
    const rangeRes = await request(app.getHttpServer())
      .get(
        `/api/events/search?from=${encodeURIComponent(d2.toISOString())}&to=${encodeURIComponent(d4.toISOString())}`,
      )
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    expect((rangeRes.body as Array<{ id: string }>).map((e) => e.id)).toEqual([
      evt2.id,
      evt4.id,
    ]);

    // Past `from` still excludes past events
    const pastFromRes = await request(app.getHttpServer())
      .get(
        `/api/events/search?from=${encodeURIComponent(pastDate(5).toISOString())}&to=${encodeURIComponent(d2.toISOString())}`,
      )
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    expect(
      (pastFromRes.body as Array<{ id: string }>).map((e) => e.id),
    ).toEqual([evt2.id]);

    // `to` earlier than now returns []
    const pastToRes = await request(app.getHttpServer())
      .get(
        `/api/events/search?to=${encodeURIComponent(pastDate(1).toISOString())}`,
      )
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    expect(pastToRes.body).toEqual([]);
  });

  it('I6: filters inclusive price range [minPrice, maxPrice] in paise including 0 and equal bounds', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    const freeEvt = await seedEvent({
      eventCode: 'P-0',
      dateTime: futureDate(1),
      ticketPricePaise: 0,
    });
    const midEvt = await seedEvent({
      eventCode: 'P-500',
      dateTime: futureDate(2),
      ticketPricePaise: 50_000,
    });
    await seedEvent({
      eventCode: 'P-2000',
      dateTime: futureDate(3),
      ticketPricePaise: 200_000,
    });

    const rangeRes = await request(app.getHttpServer())
      .get('/api/events/search?minPrice=0&maxPrice=50000')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    expect((rangeRes.body as Array<{ id: string }>).map((e) => e.id)).toEqual([
      freeEvt.id,
      midEvt.id,
    ]);

    const exactRes = await request(app.getHttpServer())
      .get('/api/events/search?minPrice=50000&maxPrice=50000')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    expect((exactRes.body as Array<{ id: string }>).map((e) => e.id)).toEqual([
      midEvt.id,
    ]);
  });

  it('I7: combines all active filters with AND semantics', async () => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    const targetDate = futureDate(5);
    const fromIso = futureDate(4).toISOString();
    const toIso = futureDate(6).toISOString();

    const exactMatch = await seedEvent({
      eventCode: 'AND-MATCH',
      name: 'Cloud Summit India',
      venue: 'Bengaluru Expo',
      category: 'CONFERENCE',
      dateTime: targetDate,
      ticketPricePaise: 150_000,
    });
    // Misses only name
    await seedEvent({
      eventCode: 'MISS-NAME',
      name: 'Music Fest',
      venue: 'Bengaluru Expo',
      category: 'CONFERENCE',
      dateTime: targetDate,
      ticketPricePaise: 150_000,
    });
    // Misses only venue
    await seedEvent({
      eventCode: 'MISS-VENUE',
      name: 'Cloud Summit India',
      venue: 'Delhi Stadium',
      category: 'CONFERENCE',
      dateTime: targetDate,
      ticketPricePaise: 150_000,
    });
    // Misses only category
    await seedEvent({
      eventCode: 'MISS-CAT',
      name: 'Cloud Summit India',
      venue: 'Bengaluru Expo',
      category: 'CONCERT',
      dateTime: targetDate,
      ticketPricePaise: 150_000,
    });
    // Misses only date range
    await seedEvent({
      eventCode: 'MISS-DATE',
      name: 'Cloud Summit India',
      venue: 'Bengaluru Expo',
      category: 'CONFERENCE',
      dateTime: futureDate(10),
      ticketPricePaise: 150_000,
    });
    // Misses only price range
    await seedEvent({
      eventCode: 'MISS-PRICE',
      name: 'Cloud Summit India',
      venue: 'Bengaluru Expo',
      category: 'CONFERENCE',
      dateTime: targetDate,
      ticketPricePaise: 500_000,
    });

    const res = await request(app.getHttpServer())
      .get(
        `/api/events/search?name=summit&venue=bengaluru&category=CONFERENCE&from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}&minPrice=100000&maxPrice=200000`,
      )
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);

    expect((res.body as Array<{ id: string }>).map((e) => e.id)).toEqual([
      exactMatch.id,
    ]);
  });

  it.each([
    [
      'reversed date range (from > to)',
      `/api/events/search?from=${encodeURIComponent(futureDate(5).toISOString())}&to=${encodeURIComponent(futureDate(2).toISOString())}`,
    ],
    [
      'reversed price range (minPrice > maxPrice)',
      '/api/events/search?minPrice=5000&maxPrice=1000',
    ],
    ['negative minPrice', '/api/events/search?minPrice=-1'],
    ['invalid category', '/api/events/search?category=INVALID'],
    ['invalid from date', '/api/events/search?from=not-a-date'],
    ['whitespace-only name', '/api/events/search?name=%20%20%20'],
    ['unsupported includePast param', '/api/events/search?includePast=true'],
    ['unknown query param', '/api/events/search?unknown=1'],
  ])('I8: rejects %s with 400 Bad Request', async (_label, url) => {
    const { token: userToken } = await seedUserAndToken(
      'USER',
      'user@example.com',
    );

    await request(app.getHttpServer())
      .get(url)
      .set('Authorization', `Bearer ${userToken}`)
      .expect(400);
  });

  it('I9: returns Event scalar fields (ticketPricePaise) without bookings or changeHistory', async () => {
    const { user: admin } = await seedUserAndToken(
      'ADMIN',
      'admin@example.com',
    );
    const { user: buyer, token: buyerToken } = await seedUserAndToken(
      'USER',
      'buyer@example.com',
    );

    const event = await seedEvent({
      eventCode: 'SRCH-SHAPE',
      name: 'Shape Search Event',
      venue: 'Hall B',
      category: 'THEATRE',
      ticketPricePaise: 75_000,
      totalSeats: 30,
      seatsAvailable: 28,
    });

    await prisma.booking.create({
      data: {
        userId: buyer.id,
        eventId: event.id,
        tickets: 2,
        unitPricePaise: 75_000,
        totalPricePaise: 150_000,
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
      .get('/api/events/search?name=Shape')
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
    expect(item.ticketPricePaise).toBe(75_000);
    expect(item.bookings).toBeUndefined();
    expect(item.changeHistory).toBeUndefined();
  });
});
