import { ValidationPipe } from '@nestjs/common';
import { CreateEventDto } from './create-event.dto.js';

describe('CreateEventDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const futureIso = () => new Date(Date.now() + 86_400_000).toISOString();

  const validPayload = () => ({
    eventCode: '  rock-2026  ',
    name: '  Rock Night  ',
    venue: '  Main Arena  ',
    category: 'CONCERT',
    dateTime: futureIso(),
    ticketPricePaise: 150000,
    totalSeats: 200,
  });

  const validateBody = (body: Record<string, unknown>) =>
    pipe.transform(body, { type: 'body', metatype: CreateEventDto });

  it('U1: accepts valid payload, trims strings, and uppercases eventCode', async () => {
    const dto = (await validateBody(validPayload())) as Record<
      string,
      unknown
    >;

    expect(dto.eventCode).toBe('ROCK-2026');
    expect(dto.name).toBe('Rock Night');
    expect(dto.venue).toBe('Main Arena');
    expect(dto.category).toBe('CONCERT');
    expect(dto.ticketPricePaise).toBe(150000);
    expect(dto.totalSeats).toBe(200);
  });

  it.each([
    ['missing fields', {}],
    ['whitespace-only eventCode', { ...validPayload(), eventCode: '   ' }],
    ['whitespace-only name', { ...validPayload(), name: '   ' }],
    ['whitespace-only venue', { ...validPayload(), venue: '   ' }],
    ['invalid category', { ...validPayload(), category: 'FESTIVAL' }],
    ['invalid dateTime', { ...validPayload(), dateTime: 'not-a-date' }],
    ['non-integer ticketPricePaise', { ...validPayload(), ticketPricePaise: 99.5 }],
    ['non-integer totalSeats', { ...validPayload(), totalSeats: 10.5 }],
  ])('U2: rejects %s', async (_label, payload) => {
    await expect(validateBody(payload)).rejects.toThrow();
  });

  it('U3: enforces ticketPricePaise bounds (0 and 10_000_000 pass; -1 and 10_000_001 fail)', async () => {
    await expect(
      validateBody({ ...validPayload(), ticketPricePaise: 0 }),
    ).resolves.toBeDefined();
    await expect(
      validateBody({ ...validPayload(), ticketPricePaise: 10_000_000 }),
    ).resolves.toBeDefined();

    await expect(
      validateBody({ ...validPayload(), ticketPricePaise: -1 }),
    ).rejects.toThrow();
    await expect(
      validateBody({ ...validPayload(), ticketPricePaise: 10_000_001 }),
    ).rejects.toThrow();
  });

  it('U4: enforces totalSeats bounds (0 and 100_000 pass; -1 and 100_001 fail)', async () => {
    await expect(
      validateBody({ ...validPayload(), totalSeats: 0 }),
    ).resolves.toBeDefined();
    await expect(
      validateBody({ ...validPayload(), totalSeats: 100_000 }),
    ).resolves.toBeDefined();

    await expect(
      validateBody({ ...validPayload(), totalSeats: -1 }),
    ).rejects.toThrow();
    await expect(
      validateBody({ ...validPayload(), totalSeats: 100_001 }),
    ).rejects.toThrow();
  });

  it('U5: rejects non-whitelisted fields (seatsAvailable, status, id) while valid base payload passes', async () => {
    const base = validPayload();
    await expect(validateBody(base)).resolves.toBeDefined();

    for (const extra of [
      { seatsAvailable: 50 },
      { status: 'CANCELLED' },
      { id: '00000000-0000-0000-0000-000000000000' },
    ]) {
      await expect(validateBody({ ...base, ...extra })).rejects.toThrow();
    }
  });
});
