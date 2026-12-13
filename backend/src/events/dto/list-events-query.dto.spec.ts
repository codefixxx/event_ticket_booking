import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ListEventsQueryDto } from './list-events-query.dto.js';

describe('ListEventsQueryDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const validateQuery = (query: Record<string, unknown>) =>
    pipe.transform(query, { type: 'query', metatype: ListEventsQueryDto });

  it('U1: accepts empty query with includePast undefined', async () => {
    const dto = (await validateQuery({})) as Record<string, unknown>;

    expect(dto).toBeInstanceOf(ListEventsQueryDto);
    expect(dto.includePast).toBeUndefined();
  });

  it.each([
    ['string "true"', 'true', true],
    ['boolean true', true, true],
    ['string "false"', 'false', false],
    ['boolean false', false, false],
  ])(
    'U2: transforms valid includePast (%s) to %s',
    async (_label, input, expected) => {
      const dto = (await validateQuery({ includePast: input })) as Record<
        string,
        unknown
      >;

      expect(dto.includePast).toBe(expected);
    },
  );

  it.each([
    ['"yes"', 'yes'],
    ['"1"', '1'],
    ['"0"', '0'],
    ['empty string', ''],
    ['"null"', 'null'],
    ['null', null],
    ['number 123', 123],
  ])(
    'U3: rejects invalid includePast (%s) via boolean validation',
    async (_label, invalidValue) => {
      let caught: unknown;
      try {
        await validateQuery({ includePast: invalidValue });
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

      expect(messages.some((msg) => /boolean/i.test(msg))).toBe(true);
      expect(messages.some((msg) => /should not exist/i.test(msg))).toBe(
        false,
      );
    },
  );

  it('U4: rejects non-whitelisted query parameters after valid baseline passes', async () => {
    await expect(validateQuery({})).resolves.toBeInstanceOf(
      ListEventsQueryDto,
    );

    for (const extra of [
      { foo: 'bar' },
      { status: 'CANCELLED' },
      { role: 'ADMIN' },
    ]) {
      await expect(validateQuery(extra)).rejects.toThrow(BadRequestException);
    }
  });
});
