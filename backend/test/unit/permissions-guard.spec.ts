import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { ActorPrincipal } from '../../src/common/context/request-context';
import { IS_PUBLIC_KEY, REQUIRED_PERMISSIONS_KEY } from '../../src/common/decorators/auth.decorators';
import { ForbiddenError, UnauthorizedError } from '../../src/common/errors/domain.errors';
import {
  actorHasVerifiedGlobalAdminScope,
  actorHasVerifiedSuperAdminScope,
  PermissionsGuard,
} from '../../src/common/guards/permissions.guard';

function makeContext(actor?: ActorPrincipal): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ actor }),
    }),
  } as unknown as ExecutionContext;
}

describe('PermissionsGuard — Strict Authorization & No Blanket Global-Admin Bypass', () => {
  const makeGuard = (opts: { isPublic?: boolean; required?: string[] }) => {
    const reflector = {
      getAllAndOverride: (key: string) => {
        if (key === IS_PUBLIC_KEY) return opts.isPublic ?? false;
        if (key === REQUIRED_PERMISSIONS_KEY) return opts.required ?? [];
        return undefined;
      },
    } as unknown as Reflector;
    return new PermissionsGuard(reflector);
  };

  const globalAdminWithoutSensitivePerms: ActorPrincipal = {
    userId: 'u-admin',
    externalAuthId: 'ext-admin',
    email: 'admin@caregrid.bd',
    fullName: 'Global Admin',
    userType: 'STAFF',
    roles: ['SYSTEM_ADMIN'],
    permissions: new Set(['audit:read', 'identity:users:read']),
    scopes: [{ roleCode: 'SYSTEM_ADMIN', scopeType: 'GLOBAL', organizationId: null, locationId: null }],
    isGlobalAdmin: true,
  };

  const verifiedSuperAdmin: ActorPrincipal = {
    userId: 'u-superadmin',
    externalAuthId: 'ext-superadmin',
    email: 'superadmin@caregrid.bd',
    fullName: 'CareGrid Superadmin',
    userType: 'STAFF',
    roles: ['SUPERADMIN'],
    permissions: new Set(),
    scopes: [{ roleCode: 'SUPERADMIN', scopeType: 'GLOBAL', organizationId: null, locationId: null }],
    isGlobalAdmin: true,
    isSuperAdmin: true,
  };

  const nonGlobalSuperAdmin: ActorPrincipal = {
    userId: 'u-scoped-super',
    externalAuthId: 'ext-scoped-super',
    email: 'scoped-super@caregrid.bd',
    fullName: 'Scoped Superadmin',
    userType: 'STAFF',
    roles: ['SUPERADMIN'],
    permissions: new Set(),
    scopes: [
      { roleCode: 'SUPERADMIN', scopeType: 'ORGANIZATION', organizationId: 'org-1', locationId: null },
    ],
    isGlobalAdmin: false,
  };

  const customerActor: ActorPrincipal = {
    userId: 'u-cust',
    externalAuthId: 'ext-cust',
    email: 'patient@caregrid.bd',
    fullName: 'Ayesha Rahman',
    userType: 'CUSTOMER',
    roles: ['CUSTOMER'],
    permissions: new Set(['customers:self', 'orders:create', 'orders:read', 'prescriptions:upload']),
    scopes: [{ roleCode: 'CUSTOMER', scopeType: 'SELF', organizationId: null, locationId: null }],
    isGlobalAdmin: false,
  };

  it('rejects unauthenticated requests on protected routes', () => {
    const guard = makeGuard({ required: ['inventory:read'] });
    expect(() => guard.canActivate(makeContext(undefined))).toThrow(UnauthorizedError);
  });

  it('allows @Public() routes without an actor', () => {
    const guard = makeGuard({ isPublic: true, required: ['catalog:read'] });
    expect(guard.canActivate(makeContext(undefined))).toBe(true);
  });

  it.each([
    'prescriptions:review',
    'prescriptions:read',
    'customers:self',
    'finance:journal:post',
    'payments:refund',
    'hr:payslips:self',
  ])('blocks blanket global-admin bypass for sensitive permission %s', (perm) => {
    const guard = makeGuard({ required: [perm] });
    expect(() => guard.canActivate(makeContext(globalAdminWithoutSensitivePerms))).toThrow(
      ForbiddenError,
    );
  });

  it('allows verified GLOBAL SYSTEM_ADMIN on non-sensitive administrative routes', () => {
    const guard = makeGuard({ required: ['organizations:manage'] });
    expect(guard.canActivate(makeContext(globalAdminWithoutSensitivePerms))).toBe(true);
  });

  it('allows pharmacist holding explicit prescriptions:review permission', () => {
    const pharmacist: ActorPrincipal = {
      userId: 'u-pharm',
      externalAuthId: 'ext-pharm',
      email: 'pharm@caregrid.bd',
      fullName: 'Dr. Nusrat',
      userType: 'STAFF',
      roles: ['PHARMACIST'],
      permissions: new Set(['prescriptions:read', 'prescriptions:review']),
      scopes: [{ roleCode: 'PHARMACIST', scopeType: 'ORGANIZATION', organizationId: 'org-1', locationId: null }],
      isGlobalAdmin: false,
    };
    const guard = makeGuard({ required: ['prescriptions:review'] });
    expect(guard.canActivate(makeContext(pharmacist))).toBe(true);
  });

  it('keeps pharmacist restricted from finance, HR, and admin permissions', () => {
    const pharmacist: ActorPrincipal = {
      userId: 'u-pharm',
      externalAuthId: 'ext-pharm',
      email: 'pharm@caregrid.bd',
      fullName: 'Dr. Nusrat',
      userType: 'STAFF',
      roles: ['PHARMACIST'],
      permissions: new Set(['prescriptions:read', 'prescriptions:review']),
      scopes: [{ roleCode: 'PHARMACIST', scopeType: 'ORGANIZATION', organizationId: 'org-1', locationId: null }],
      isGlobalAdmin: false,
    };
    for (const perm of ['finance:journal:post', 'hr:payroll:approve', 'admin:settings:manage']) {
      const guard = makeGuard({ required: [perm] });
      expect(() => guard.canActivate(makeContext(pharmacist))).toThrow(ForbiddenError);
    }
  });

  it('keeps CUSTOMER restricted to customer-only permissions', () => {
    expect(makeGuard({ required: ['customers:self'] }).canActivate(makeContext(customerActor))).toBe(
      true,
    );
    for (const perm of [
      'prescriptions:review',
      'orders:read:all',
      'finance:read',
      'hr:manage',
      'identity:users:manage',
    ]) {
      expect(() =>
        makeGuard({ required: [perm] }).canActivate(makeContext(customerActor)),
      ).toThrow(ForbiddenError);
    }
  });

  it.each([
    'prescriptions:upload',
    'prescriptions:read',
    'prescriptions:review',
    'customers:self',
    'finance:read',
    'finance:coa:manage',
    'finance:periods:manage',
    'finance:journal:post',
    'payments:create',
    'payments:capture',
    'payments:manage',
    'payments:refund',
    'hr:manage',
    'hr:leave:request',
    'hr:payroll:manage',
    'hr:payroll:approve',
    'hr:payslips:self',
    'inventory:recall',
    'orders:manage',
    'procurement:po:approve',
    'partners:settle',
    'logistics:dispatch',
    'logistics:deliver',
    'pickup:manage',
    'catalog:substitutions:approve',
    'pricing:approve',
    'organizations:manage',
    'notifications:send',
    'reporting:finance:read',
    'compliance:recall',
    'admin:settings:manage',
    'outbox:replay',
    'audit:read',
    'identity:roles:assign',
  ])('allows verified GLOBAL SUPERADMIN on every permission including %s', (perm) => {
    expect(actorHasVerifiedSuperAdminScope(verifiedSuperAdmin)).toBe(true);
    expect(actorHasVerifiedGlobalAdminScope(verifiedSuperAdmin)).toBe(false);
    const guard = makeGuard({ required: [perm] });
    expect(guard.canActivate(makeContext(verifiedSuperAdmin))).toBe(true);
  });

  it('rejects SUPERADMIN role without GLOBAL scope from bypassing permissions', () => {
    expect(actorHasVerifiedSuperAdminScope(nonGlobalSuperAdmin)).toBe(false);
    for (const perm of ['prescriptions:review', 'finance:journal:post', 'organizations:manage']) {
      const guard = makeGuard({ required: [perm] });
      expect(() => guard.canActivate(makeContext(nonGlobalSuperAdmin))).toThrow(ForbiddenError);
    }
  });
});
