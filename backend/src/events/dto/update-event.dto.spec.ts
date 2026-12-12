import { ValidationPipe } from '@nestjs/common';
import { UpdateEventDto } from './update-event.dto.js';

describe('UpdateEventDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const futureIso = () => new Date(Date.now() + 86_400_000).toISOString();

  const validateBody = (body: Record<string, unknown>) =>
    pipe.transform(body, { type: 'body', metatype: UpdateEventDto });

  it('U1: accepts partial updates and trims/uppercases eventCode and trims name/venue', async () => {
    const priceOnly = (await validateBody({
      ticketPricePaise: 200000,
    })) as Record<string, unknown>;
    expect(priceOnly.ticketPricePaise).toBe(200000);

    const textUpdate = (await validateBody({
      eventCode: '  jazz-2026  ',
      name: '  Jazz Night  ',
      venue: '  Blue Hall  ',
    })) as Record<string, unknown>;
    expect(textUpdate.eventCode).toBe('JAZZ-2026');
    expect(textUpdate.name).toBe('Jazz Night');
    expect(textUpdate.venue).toBe('Blue Hall');
  });

  it('U2: rejects empty {} body', async () => {
    await expect(validateBody({})).rejects.toThrow();
  });

  it.each([
    ['null eventCode', { eventCode: null }],
    ['null name', { name: null }],
    ['null venue', { venue: null }],
    ['null category', { category: null }],
    ['null dateTime', { dateTime: null }],
    ['null ticketPricePaise', { ticketPricePaise: null }],
    ['whitespace-only eventCode', { eventCode: '   ' }],
    ['whitespace-only name', { name: '   ' }],
    ['whitespace-only venue', { venue: '   ' }],
    ['invalid category', { category: 'FESTIVAL' }],
    ['invalid dateTime', { dateTime: 'not-a-date' }],
    ['non-integer ticketPricePaise', { ticketPricePaise: 99.5 }],
    ['negative ticketPricePaise', { ticketPricePaise: -1 }],
    ['above-max ticketPricePaise', { ticketPricePaise: 10_000_001 }],
  ])('U3: rejects %s', async (_label, payload) => {
    await expect(validateBody(payload)).rejects.toThrow();
  });

  it('U3b: accepts ticketPricePaise boundary values 0 and 10_000_000 and valid dateTime/category', async () => {
    await expect(validateBody({ ticketPricePaise: 0 })).resolves.toBeDefined();
    await expect(
      validateBody({ ticketPricePaise: 10_000_000 }),
    ).resolves.toBeDefined();
    await expect(
      validateBody({ category: 'SPORTS', dateTime: futureIso() }),
    ).resolves.toBeDefined();
  });

  it('U4: rejects forbidden/non-whitelisted fields while valid partial payload passes', async () => {
    const basePayload = { name: 'Updated Name' };
    await expect(validateBody(basePayload)).resolves.toBeDefined();

    for (const extra of [
      { id: '00000000-0000-0000-0000-000000000000' },
      { status: 'CANCELLED' },
      { seatsAvailable: 10 },
      { totalSeats: 500 },
      { createdAt: new Date().toISOString() },
      { updatedAt: new Date().toISOString() },
      { unknownField: 'nope' },
    ]) {
      await expect(
        validateBody({ ...basePayload, ...extra }),
      ).rejects.toThrow();
    }
  });
});
