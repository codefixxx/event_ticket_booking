import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { SearchEventsQueryDto } from './search-events-query.dto.js';

describe('SearchEventsQueryDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const validBaseQuery = (): Record<string, unknown> => ({
    name: '  rock night  ',
    venue: '  main arena  ',
    category: 'CONCERT',
    from: '2030-01-01T10:00:00.000Z',
    to: '2030-01-10T10:00:00.000Z',
    minPrice: '0',
    maxPrice: '50000',
  });

  const validateQuery = (query: Record<string, unknown>) =>
    pipe.transform(query, { type: 'query', metatype: SearchEventsQueryDto });

  const expectFieldValidationError = async (query: Record<string, unknown>) => {
    let caught: unknown;
    try {
      await validateQuery(query);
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

    // Against an empty DTO stub, forbidNonWhitelisted rejects declared fields
    // as "should not exist" rather than running the real field/range validator.
    expect(messages.some((msg) => /should not exist/i.test(msg))).toBe(false);
  };

  it('U1: accepts empty query and valid combined filters with trimming and integer price parsing', async () => {
    const emptyDto = await validateQuery({});
    expect(emptyDto).toBeInstanceOf(SearchEventsQueryDto);

    const dto = (await validateQuery(validBaseQuery())) as Record<
      string,
      unknown
    >;

    expect(dto.name).toBe('rock night');
    expect(dto.venue).toBe('main arena');
    expect(dto.category).toBe('CONCERT');
    expect(dto.from).toBe('2030-01-01T10:00:00.000Z');
    expect(dto.to).toBe('2030-01-10T10:00:00.000Z');
    expect(dto.minPrice).toBe(0);
    expect(dto.maxPrice).toBe(50_000);
  });

  it.each([
    ['whitespace-only name', { name: '   ' }],
    ['whitespace-only venue', { venue: '   ' }],
    ['invalid category', { category: 'FESTIVAL' }],
    ['invalid from date', { from: 'not-a-date' }],
    ['invalid to date', { to: '2030-13-45' }],
    ['negative minPrice', { minPrice: '-1' }],
    ['negative maxPrice', { maxPrice: '-5' }],
    ['non-integer minPrice', { minPrice: '99.5' }],
    ['non-numeric maxPrice', { maxPrice: 'abc' }],
    ['empty minPrice', { minPrice: '' }],
    ['null name', { name: null }],
    ['null minPrice', { minPrice: null }],
  ])('U2: rejects %s from an otherwise-valid baseline', async (_label, override) => {
    await expectFieldValidationError({
      ...validBaseQuery(),
      ...override,
    });
  });

  it('U3a: rejects reversed date range (from > to)', async () => {
    await expectFieldValidationError({
      ...validBaseQuery(),
      from: '2030-01-10T10:00:00.000Z',
      to: '2030-01-01T10:00:00.000Z',
    });
  });

  it('U3b: rejects reversed price range (minPrice > maxPrice)', async () => {
    await expectFieldValidationError({
      ...validBaseQuery(),
      minPrice: '5000',
      maxPrice: '1000',
    });
  });

  it('U3c: accepts equal date and price boundaries (from === to, minPrice === maxPrice)', async () => {
    const equalDates = (await validateQuery({
      from: '2030-01-05T10:00:00.000Z',
      to: '2030-01-05T10:00:00.000Z',
    })) as Record<string, unknown>;
    expect(equalDates.from).toBe('2030-01-05T10:00:00.000Z');
    expect(equalDates.to).toBe('2030-01-05T10:00:00.000Z');

    const equalPrices = (await validateQuery({
      minPrice: '2500',
      maxPrice: '2500',
    })) as Record<string, unknown>;
    expect(equalPrices.minPrice).toBe(2500);
    expect(equalPrices.maxPrice).toBe(2500);
  });

  it('U3d: accepts INT4_MAX (2147483647) for minPrice and maxPrice, and rejects 2147483648 and values above Number.MAX_SAFE_INTEGER', async () => {
    const atInt4Max = (await validateQuery({
      minPrice: '2147483647',
      maxPrice: '2147483647',
    })) as Record<string, unknown>;
    expect(atInt4Max.minPrice).toBe(2_147_483_647);
    expect(atInt4Max.maxPrice).toBe(2_147_483_647);

    await expectFieldValidationError({ minPrice: '2147483648' });
    await expectFieldValidationError({ maxPrice: '2147483648' });
    await expectFieldValidationError({ minPrice: '9007199254740992' });
    await expectFieldValidationError({ maxPrice: '9007199254740993' });
  });

  it.each([
    ['foo', { foo: 'bar' }],
    ['status', { status: 'CANCELLED' }],
    ['role', { role: 'ADMIN' }],
    ['includePast', { includePast: 'true' }],
  ])(
    'U4: accepts valid baseline first, then rejects non-whitelisted param (%s)',
    async (_label, extra) => {
      await expect(validateQuery(validBaseQuery())).resolves.toBeInstanceOf(
        SearchEventsQueryDto,
      );

      await expect(
        validateQuery({ ...validBaseQuery(), ...extra }),
      ).rejects.toThrow(BadRequestException);
    },
  );
});
