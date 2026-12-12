import { ValidationPipe } from '@nestjs/common';
import { LoginDto } from './login.dto.js';

describe('LoginDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const validateBody = (body: Record<string, unknown>) =>
    pipe.transform(body, { type: 'body', metatype: LoginDto });

  it('U1: accepts valid payload, trims+lowercases email, and does not trim password', async () => {
    const dto = (await validateBody({
      email: '  ALICE@Example.COM  ',
      password: '  Password123!  ',
    })) as Record<string, unknown>;

    expect(dto.email).toBe('alice@example.com');
    expect(dto.password).toBe('  Password123!  ');
  });

  it.each([
    ['missing fields', {}],
    ['invalid email', { email: 'not-an-email', password: 'Password123!' }],
    ['empty password', { email: 'alice@example.com', password: '' }],
    ['null values', { email: null, password: 'Password123!' }],
    ['wrong field types', { email: 'alice@example.com', password: 123 }],
  ])('U2: rejects %s', async (_label, payload) => {
    await expect(validateBody(payload)).rejects.toThrow();
  });

  it('U3: rejects non-whitelisted fields (role, id) while valid base payload passes', async () => {
    const basePayload = {
      email: 'alice@example.com',
      password: 'Password123!',
    };

    await expect(validateBody(basePayload)).resolves.toBeDefined();

    for (const extra of [
      { role: 'ADMIN' },
      { id: '00000000-0000-0000-0000-000000000000' },
    ]) {
      await expect(
        validateBody({
          ...basePayload,
          ...extra,
        }),
      ).rejects.toThrow();
    }
  });
});
