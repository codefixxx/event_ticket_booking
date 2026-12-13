import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateBookingDto } from './create-booking.dto.js';

describe('CreateBookingDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const validateBody = (body: Record<string, unknown>) =>
    pipe.transform(body, { type: 'body', metatype: CreateBookingDto });

  const expectTicketsValidationError = async (
    body: Record<string, unknown>,
  ) => {
    let caught: unknown;
    try {
      await validateBody(body);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(BadRequestException);
    const response = (caught as BadRequestException).getResponse() as {
      message?: string | string[];
    };
    const messages = Array.isArray(response.message)
      ? response.message
      : [String(response.message ?? '')];

    expect(messages.some((msg) => /should not exist/i.test(msg))).toBe(false);
  };

  it('U1: accepts valid tickets boundaries (1 and 200)', async () => {
    const minDto = (await validateBody({ tickets: 1 })) as Record<
      string,
      unknown
    >;
    expect(minDto).toBeInstanceOf(CreateBookingDto);
    expect(minDto.tickets).toBe(1);

    const maxDto = (await validateBody({ tickets: 200 })) as Record<
      string,
      unknown
    >;
    expect(maxDto).toBeInstanceOf(CreateBookingDto);
    expect(maxDto.tickets).toBe(200);
  });

  it('U2: rejects missing tickets ({})', async () => {
    await expect(validateBody({})).rejects.toThrow(BadRequestException);
  });

  it.each([
    ['zero (0)', { tickets: 0 }],
    ['negative (-1)', { tickets: -1 }],
    ['decimal (1.5)', { tickets: 1.5 }],
    ['string ("2")', { tickets: '2' }],
    ['null', { tickets: null }],
    ['above per-booking limit (201)', { tickets: 201 }],
  ])('U2: rejects invalid tickets (%s)', async (_label, payload) => {
    await expectTicketsValidationError(payload);
  });

  it.each([
    ['userId', { userId: '11111111-1111-4111-8111-111111111111' }],
    ['unitPricePaise', { unitPricePaise: 0 }],
    ['totalPricePaise', { totalPricePaise: 0 }],
    ['status', { status: 'CONFIRMED' }],
    ['unknown property', { extra: true }],
  ])(
    'U3: accepts valid baseline { tickets: 2 } first, then rejects extra field (%s)',
    async (_label, extra) => {
      await expect(validateBody({ tickets: 2 })).resolves.toBeInstanceOf(
        CreateBookingDto,
      );

      await expect(validateBody({ tickets: 2, ...extra })).rejects.toThrow(
        BadRequestException,
      );
    },
  );
});
