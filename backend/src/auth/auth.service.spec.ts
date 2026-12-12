import { jest } from '@jest/globals';
import { ConflictException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import { RegisterDto } from './dto/register.dto.js';

describe('AuthService.register (U7: P2002 vs unrelated DB errors)', () => {
  let authService: AuthService;
  let createUserMock: jest.Mock<(args: unknown) => Promise<unknown>>;

  beforeEach(async () => {
    createUserMock = jest.fn<(args: unknown) => Promise<unknown>>();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: PrismaService,
          useValue: {
            user: {
              create: createUserMock,
            },
          },
        },
        {
          provide: JwtService,
          useValue: {
            signAsync: jest.fn(),
          },
        },
      ],
    }).compile();

    authService = module.get(AuthService);
  });

  const callRegister = (dto: RegisterDto) =>
    (
      authService as unknown as {
        register: (input: RegisterDto) => Promise<unknown>;
      }
    ).register(dto);

  it('U7a: maps email-specific Prisma P2002 error to ConflictException (409)', async () => {
    const p2002 = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the fields: (`email`)',
      {
        code: 'P2002',
        clientVersion: '7.10.1',
        meta: { target: ['email'] },
      },
    );
    createUserMock.mockRejectedValueOnce(p2002);

    await expect(
      callRegister({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'Password123!',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('U7b: does not convert unrelated database errors into ConflictException (409)', async () => {
    const dbError = new Error('Connection terminated unexpectedly');
    createUserMock.mockRejectedValueOnce(dbError);

    const promise = callRegister({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'Password123!',
    });

    await expect(promise).rejects.toThrow('Connection terminated unexpectedly');
    await expect(promise).rejects.not.toBeInstanceOf(ConflictException);
  });
});
