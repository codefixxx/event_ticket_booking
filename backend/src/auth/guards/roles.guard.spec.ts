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

@Roles('ADMIN')
class ClassAdminController {
  inheritedAdmin() {}
}

@Roles('ADMIN')
class ClassAdminOverrideController {
  @Roles('USER')
  userOnly() {}
}

class MultiRoleController {
  @Roles('USER', 'ADMIN')
  bothRoles() {}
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

  it('U10: enforces class-level @Roles("ADMIN") (USER gets ForbiddenException, ADMIN passes)', () => {
    const userCtx = createContext(ClassAdminController, 'inheritedAdmin', {
      id: 'user-1',
      email: 'user@example.com',
      role: 'USER',
    });
    const adminCtx = createContext(ClassAdminController, 'inheritedAdmin', {
      id: 'admin-1',
      email: 'admin@example.com',
      role: 'ADMIN',
    });

    expect(() => guard.canActivate(userCtx)).toThrow(ForbiddenException);
    expect(guard.canActivate(adminCtx)).toBe(true);
  });

  it('U11: handler @Roles("USER") overrides class @Roles("ADMIN") (USER passes, ADMIN gets ForbiddenException)', () => {
    const userCtx = createContext(ClassAdminOverrideController, 'userOnly', {
      id: 'user-1',
      email: 'user@example.com',
      role: 'USER',
    });
    const adminCtx = createContext(ClassAdminOverrideController, 'userOnly', {
      id: 'admin-1',
      email: 'admin@example.com',
      role: 'ADMIN',
    });

    expect(guard.canActivate(userCtx)).toBe(true);
    expect(() => guard.canActivate(adminCtx)).toThrow(ForbiddenException);
  });

  it('U12: allows both USER and ADMIN on @Roles("USER", "ADMIN")', () => {
    const userCtx = createContext(MultiRoleController, 'bothRoles', {
      id: 'user-1',
      email: 'user@example.com',
      role: 'USER',
    });
    const adminCtx = createContext(MultiRoleController, 'bothRoles', {
      id: 'admin-1',
      email: 'admin@example.com',
      role: 'ADMIN',
    });

    expect(guard.canActivate(userCtx)).toBe(true);
    expect(guard.canActivate(adminCtx)).toBe(true);
  });

  it('U13: throws ForbiddenException when request.user.role is missing or unknown', () => {
    const missingRoleCtx = createContext(AdminRouteController, 'adminOnly', {
      id: 'user-1',
      email: 'user@example.com',
    } as unknown as { id: string; email: string; role: string });
    const unknownRoleCtx = createContext(AdminRouteController, 'adminOnly', {
      id: 'user-2',
      email: 'guest@example.com',
      role: 'GUEST',
    });

    expect(() => guard.canActivate(missingRoleCtx)).toThrow(ForbiddenException);
    expect(() => guard.canActivate(unknownRoleCtx)).toThrow(ForbiddenException);
  });
});
