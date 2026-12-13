import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { AddSeatsDto } from './add-seats.dto.js';

describe('AddSeatsDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const validateBody = (body: Record<string, unknown>) =>
    pipe.transform(body, { type: 'body', metatype: AddSeatsDto });

  const expectSeatsValidationError = async (body: Record<string, unknown>) => {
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

    // Against an empty DTO stub, forbidNonWhitelisted rejects `seats` as
    // "should not exist" rather than running the real seats field validator.
    expect(messages.some((msg) => /should not exist/i.test(msg))).toBe(false);
  };

  it('U1: accepts valid seats boundaries (1 and 100000)', async () => {
    const minDto = (await validateBody({ seats: 1 })) as Record<
      string,
      unknown
    >;
    expect(minDto).toBeInstanceOf(AddSeatsDto);
    expect(minDto.seats).toBe(1);

    const maxDto = (await validateBody({ seats: 100_000 })) as Record<
      string,
      unknown
    >;
    expect(maxDto).toBeInstanceOf(AddSeatsDto);
    expect(maxDto.seats).toBe(100_000);
  });

  it('U2: rejects missing seats ({})', async () => {
    await expect(validateBody({})).rejects.toThrow(BadRequestException);
  });

  it.each([
    ['zero (0)', { seats: 0 }],
    ['negative (-1)', { seats: -1 }],
    ['decimal (1.5)', { seats: 1.5 }],
    ['string ("10")', { seats: '10' }],
    ['null', { seats: null }],
    ['above max capacity (100001)', { seats: 100_001 }],
  ])('U2: rejects invalid seats (%s)', async (_label, payload) => {
    await expectSeatsValidationError(payload);
  });

  it.each([
    ['totalSeats', { totalSeats: 50 }],
    ['seatsAvailable', { seatsAvailable: 50 }],
    ['status', { status: 'ACTIVE' }],
    ['unknown property', { extra: true }],
  ])(
    'U3: accepts valid baseline { seats: 5 } first, then rejects extra field (%s)',
    async (_label, extra) => {
      await expect(validateBody({ seats: 5 })).resolves.toBeInstanceOf(
        AddSeatsDto,
      );

      await expect(validateBody({ seats: 5, ...extra })).rejects.toThrow(
        BadRequestException,
      );
    },
  );
});
