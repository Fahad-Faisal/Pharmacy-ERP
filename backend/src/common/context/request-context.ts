import { createParamDecorator, type ExecutionContext } from '@nestjs/common';

export interface RoleScopeAssignment {
  roleCode: string;
  scopeType: 'GLOBAL' | 'ORGANIZATION' | 'LOCATION' | 'PARTNER' | 'SELF';
  organizationId: string | null;
  locationId: string | null;
}

export interface ActorPrincipal {
  userId: string;
  externalAuthId: string | null;
  email: string;
  fullName: string;
  userType: 'CUSTOMER' | 'STAFF' | 'PARTNER_USER' | 'RIDER' | 'SYSTEM';
  roles: string[];
  permissions: Set<string>;
  scopes: RoleScopeAssignment[];
  isGlobalAdmin: boolean;
  isSuperAdmin?: boolean;
}

export interface RequestContext {
  correlationId: string;
  ipAddress?: string;
  userAgent?: string;
  idempotencyKey?: string;
  actor: ActorPrincipal;
}

export const CurrentActor = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ActorPrincipal => {
    const req = ctx.switchToHttp().getRequest<{ actor: ActorPrincipal }>();
    return req.actor;
  },
);

export const ReqContext = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestContext => {
    const req = ctx.switchToHttp().getRequest<{
      actor: ActorPrincipal;
      correlationId: string;
      ip: string;
      headers: Record<string, string | string[] | undefined>;
    }>();

    const idempotencyHeader = req.headers['idempotency-key'];
    const ua = req.headers['user-agent'];

    return {
      correlationId: req.correlationId || 'unknown',
      ipAddress: req.ip,
      userAgent: typeof ua === 'string' ? ua : undefined,
      idempotencyKey: typeof idempotencyHeader === 'string' ? idempotencyHeader : undefined,
      actor: req.actor,
    };
  },
);

export function isVerifiedSuperAdmin(
  actor: Pick<ActorPrincipal, 'roles' | 'scopes'> | null | undefined,
): boolean {
  if (!actor) return false;
  return (
    actor.roles.includes('SUPERADMIN') &&
    actor.scopes.some((s) => s.scopeType === 'GLOBAL' && s.roleCode === 'SUPERADMIN')
  );
}

export function hasOrganizationScope(actor: ActorPrincipal, organizationId: string): boolean {
  if (actor.isGlobalAdmin || isVerifiedSuperAdmin(actor)) return true;
  return actor.scopes.some((s) => s.scopeType === 'GLOBAL' || s.organizationId === organizationId);
}

export function hasLocationScope(
  actor: ActorPrincipal,
  locationId: string,
  organizationId?: string,
): boolean {
  if (actor.isGlobalAdmin || isVerifiedSuperAdmin(actor)) return true;
  return actor.scopes.some(
    (s) =>
      s.scopeType === 'GLOBAL' ||
      s.locationId === locationId ||
      (organizationId !== undefined &&
        s.scopeType === 'ORGANIZATION' &&
        s.organizationId === organizationId),
  );
}
