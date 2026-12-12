import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from './jwt-auth.guard.js';

describe('JwtAuthGuard', () => {
  const secret = 'unit-test-jwt-secret';
  const jwtService = new JwtService({ secret });
  const configService = {
    getOrThrow: (key: string) => {
      if (key === 'JWT_SECRET') return secret;
      throw new Error(`Unexpected key: ${key}`);
    },
  } as unknown as ConfigService;

  let guard: JwtAuthGuard;

  beforeEach(() => {
    guard = new JwtAuthGuard(jwtService, configService);
  });

  const createMockContext = (authHeader?: string) => {
    const request: {
      headers: Record<string, string | undefined>;
      user?: unknown;
    } = {
      headers: authHeader !== undefined ? { authorization: authHeader } : {},
    };

    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext;

    return { context, request };
  };

  it('U1: allows valid Bearer JWT and attaches request.user = { id, email, role }', async () => {
    const token = await jwtService.signAsync({
      sub: 'user-123',
      email: 'alice@example.com',
      role: 'USER',
    });
    const { context, request } = createMockContext(`Bearer ${token}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual({
      id: 'user-123',
      email: 'alice@example.com',
      role: 'USER',
    });
  });

  it.each([
    ['missing Authorization header', undefined],
    ['non-Bearer scheme', 'Basic dXNlcjpwYXNz'],
    ['empty Bearer token', 'Bearer '],
    ['malformed JWT string', 'Bearer not.a.valid.jwt'],
  ])('U2: rejects %s with UnauthorizedException', async (_label, header) => {
    const { context } = createMockContext(header);

    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('U3: rejects token signed with wrong secret with UnauthorizedException', async () => {
    const badToken = await new JwtService({ secret: 'wrong-secret' }).signAsync(
      {
        sub: 'user-123',
        email: 'alice@example.com',
        role: 'USER',
      },
    );
    const { context } = createMockContext(`Bearer ${badToken}`);

    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('U4: rejects expired token with UnauthorizedException', async () => {
    const expiredToken = await jwtService.signAsync(
      {
        sub: 'user-123',
        email: 'alice@example.com',
        role: 'USER',
      },
      { expiresIn: -1 },
    );
    const { context } = createMockContext(`Bearer ${expiredToken}`);

    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it.each([
    ['missing sub', { email: 'alice@example.com', role: 'USER' }],
    ['missing email', { sub: 'user-123', role: 'USER' }],
    ['missing role', { sub: 'user-123', email: 'alice@example.com' }],
    [
      'invalid role',
      { sub: 'user-123', email: 'alice@example.com', role: 'SUPERADMIN' },
    ],
  ])(
    'U5: rejects valid-signature token with %s with UnauthorizedException',
    async (_label, claims) => {
      const token = await jwtService.signAsync(claims);
      const { context } = createMockContext(`Bearer ${token}`);

      await expect(guard.canActivate(context)).rejects.toThrow(
        UnauthorizedException,
      );
    },
  );
});
