import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Roles } from '../decorators/roles.decorator.js';
import { RolesGuard } from './roles.guard.js';

class PublicToRolesController {
  openRoute() {}
}

class AdminRouteController {
  @Roles('ADMIN')
  adminOnly() {}
}

describe('RolesGuard', () => {
  let guard: RolesGuard;

  beforeEach(() => {
    guard = new RolesGuard(new Reflector());
  });

  const createContext = (
    targetClass: new () => unknown,
    handlerName: string,
    user?: { id: string; email: string; role: string },
  ) => {
    const handler = targetClass.prototype[handlerName];
    return {
      getHandler: () => handler,
      getClass: () => targetClass,
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    } as unknown as ExecutionContext;
  };

  it('U6: allows authenticated USER when route has no @Roles metadata', () => {
    const context = createContext(PublicToRolesController, 'openRoute', {
      id: 'user-1',
      email: 'user@example.com',
      role: 'USER',
    });

    expect(guard.canActivate(context)).toBe(true);
  });

  it('U7: allows ADMIN when route requires @Roles("ADMIN")', () => {
    const context = createContext(AdminRouteController, 'adminOnly', {
      id: 'admin-1',
      email: 'admin@example.com',
      role: 'ADMIN',
    });

    expect(guard.canActivate(context)).toBe(true);
  });

  it('U8: throws ForbiddenException for USER on @Roles("ADMIN") route', () => {
    const context = createContext(AdminRouteController, 'adminOnly', {
      id: 'user-1',
      email: 'user@example.com',
      role: 'USER',
    });

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('U9: throws ForbiddenException when request.user is missing on @Roles("ADMIN") route', () => {
    const context = createContext(AdminRouteController, 'adminOnly', undefined);

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });
});
