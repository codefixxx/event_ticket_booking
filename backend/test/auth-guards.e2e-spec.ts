import { Controller, Get, INestApplication, UseGuards } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AuthModule } from '../src/auth/auth.module.js';
import { CurrentUser } from '../src/auth/decorators/current-user.decorator.js';
import { Roles } from '../src/auth/decorators/roles.decorator.js';
import {
  type AuthenticatedUser,
  JwtAuthGuard,
} from '../src/auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../src/auth/guards/roles.guard.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

@Controller('test-auth')
class TestProtectedController {
  @UseGuards(JwtAuthGuard)
  @Get('protected')
  getProtected(@CurrentUser() user: AuthenticatedUser) {
    return { user };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Get('admin')
  getAdmin(@CurrentUser() user: AuthenticatedUser) {
    return { user };
  }
}

describe('Auth Guards & @CurrentUser (Integration)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          envFilePath: ['.env.test'],
        }),
        PrismaModule,
        AuthModule,
      ],
      controllers: [TestProtectedController],
    })
      .overrideProvider(PrismaService)
      .useValue({
        $connect: async () => {},
        $disconnect: async () => {},
      })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    const configService = app.get(ConfigService);
    const jwtSecret = configService.getOrThrow<string>('JWT_SECRET');
    jwtService = new JwtService({ secret: jwtSecret });
  });

  afterAll(async () => {
    await app.close();
  });

  it('I1: rejects protected route without Authorization header with 401', async () => {
    await request(app.getHttpServer()).get('/test-auth/protected').expect(401);
  });

  it.each([
    ['malformed token', 'not.a.valid.jwt'],
    ['bad-signature token', 'wrong-secret'],
    ['expired token', 'expired'],
  ])(
    'I2: rejects protected route with %s with 401',
    async (_label, mode) => {
      let token = 'not.a.valid.jwt';
      if (mode === 'wrong-secret') {
        token = await new JwtService({ secret: 'wrong-secret' }).signAsync({
          sub: 'user-1',
          email: 'user@example.com',
          role: 'USER',
        });
      } else if (mode === 'expired') {
        token = await jwtService.signAsync(
          { sub: 'user-1', email: 'user@example.com', role: 'USER' },
          { expiresIn: -1 },
        );
      }

      await request(app.getHttpServer())
        .get('/test-auth/protected')
        .set('Authorization', `Bearer ${token}`)
        .expect(401);
    },
  );

  it('I3: allows valid USER token on protected route without @Roles() and returns @CurrentUser() identity', async () => {
    const token = await jwtService.signAsync({
      sub: 'user-123',
      email: 'alice@example.com',
      role: 'USER',
    });

    const res = await request(app.getHttpServer())
      .get('/test-auth/protected')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body).toEqual({
      user: {
        id: 'user-123',
        email: 'alice@example.com',
        role: 'USER',
      },
    });
  });

  it('I4: rejects USER token on @Roles("ADMIN") route with 403 Forbidden', async () => {
    const token = await jwtService.signAsync({
      sub: 'user-123',
      email: 'alice@example.com',
      role: 'USER',
    });

    await request(app.getHttpServer())
      .get('/test-auth/admin')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('I5: allows ADMIN token on @Roles("ADMIN") route with 200 and returns @CurrentUser() identity', async () => {
    const token = await jwtService.signAsync({
      sub: 'admin-999',
      email: 'admin@example.com',
      role: 'ADMIN',
    });

    const res = await request(app.getHttpServer())
      .get('/test-auth/admin')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body).toEqual({
      user: {
        id: 'admin-999',
        email: 'admin@example.com',
        role: 'ADMIN',
      },
    });
  });
});
