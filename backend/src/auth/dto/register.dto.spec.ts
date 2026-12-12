import { ValidationPipe } from '@nestjs/common';
import { RegisterDto } from './register.dto.js';

describe('RegisterDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const validateBody = (body: Record<string, unknown>) =>
    pipe.transform(body, { type: 'body', metatype: RegisterDto });

  it('U1: accepts valid payload, trims name, trims+lowercases email, and does not trim password', async () => {
    const dto = (await validateBody({
      name: '  Alice   Smith  ',
      email: '  ALICE@Example.COM  ',
      password: '  Password123!  ',
    })) as Record<string, unknown>;

    expect(dto.name).toBe('Alice   Smith');
    expect(dto.email).toBe('alice@example.com');
    expect(dto.password).toBe('  Password123!  ');
  });

  it.each([
    ['missing fields', {}],
    [
      'whitespace-only name',
      { name: '   ', email: 'alice@example.com', password: 'Password123!' },
    ],
    [
      'invalid email',
      { name: 'Alice', email: 'not-an-email', password: 'Password123!' },
    ],
    [
      'null values',
      { name: null, email: 'alice@example.com', password: 'Password123!' },
    ],
    [
      'wrong field types',
      { name: 123, email: 'alice@example.com', password: 'Password123!' },
    ],
  ])('U2: rejects %s', async (_label, payload) => {
    await expect(validateBody(payload)).rejects.toThrow();
  });

  it('U3: enforces 8-character password minimum (7 fails, 8 passes)', async () => {
    await expect(
      validateBody({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'Pass123',
      }),
    ).rejects.toThrow();

    await expect(
      validateBody({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'Abcd1234',
      }),
    ).resolves.toBeDefined();
  });

  it('U4: enforces 72 UTF-8 byte password limit for ASCII (72 passes, 73 fails)', async () => {
    const exact72 = 'a'.repeat(72);
    const over73 = 'a'.repeat(73);
    expect(Buffer.byteLength(exact72, 'utf8')).toBe(72);
    expect(Buffer.byteLength(over73, 'utf8')).toBe(73);

    await expect(
      validateBody({
        name: 'Alice',
        email: 'alice@example.com',
        password: exact72,
      }),
    ).resolves.toBeDefined();

    await expect(
      validateBody({
        name: 'Alice',
        email: 'alice@example.com',
        password: over73,
      }),
    ).rejects.toThrow();
  });

  it('U5: enforces 72 UTF-8 byte password limit for multibyte strings (72 passes, 73 fails)', async () => {
    const exact72Multibyte = '🔐'.repeat(18);
    const over73Multibyte = '🔐'.repeat(18) + 'a';
    expect(Buffer.byteLength(exact72Multibyte, 'utf8')).toBe(72);
    expect(Buffer.byteLength(over73Multibyte, 'utf8')).toBe(73);

    await expect(
      validateBody({
        name: 'Alice',
        email: 'alice@example.com',
        password: exact72Multibyte,
      }),
    ).resolves.toBeDefined();

    await expect(
      validateBody({
        name: 'Alice',
        email: 'alice@example.com',
        password: over73Multibyte,
      }),
    ).rejects.toThrow();
  });

  it('U6: rejects non-whitelisted fields (role, id, passwordHash, createdAt)', async () => {
    const basePayload = {
      name: 'Alice',
      email: 'alice@example.com',
      password: 'Password123!',
    };

    await expect(validateBody(basePayload)).resolves.toBeDefined();

    for (const extra of [
      { role: 'ADMIN' },
      { id: '00000000-0000-0000-0000-000000000000' },
      { passwordHash: 'fake' },
      { createdAt: new Date().toISOString() },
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
