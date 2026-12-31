import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY, REQUIRED_PERMISSIONS_KEY } from '../decorators/auth.decorators';
import { ForbiddenError, UnauthorizedError } from '../errors/domain.errors';
import { isVerifiedSuperAdmin, type ActorPrincipal } from '../context/request-context';

/**
 * Sensitive clinical, financial, HR, and customer-self-only capability namespaces.
 * A global administrator MUST hold the explicit verified permission in `actor.permissions`
 * rather than receiving an implicit blanket bypass.
 */
export const NO_GLOBAL_ADMIN_BYPASS_PREFIXES = [
  'prescriptions:',
  'customers:self',
  'finance:',
  'payments:',
  'hr:',
] as const;

export function isRestrictedFromAdminBypass(permission: string): boolean {
  return NO_GLOBAL_ADMIN_BYPASS_PREFIXES.some((prefix) => permission.startsWith(prefix));
}

export function actorHasVerifiedSuperAdminScope(actor: ActorPrincipal): boolean {
  return isVerifiedSuperAdmin(actor);
}

export function actorHasVerifiedGlobalAdminScope(actor: ActorPrincipal): boolean {
  return (
    actor.isGlobalAdmin &&
    actor.scopes.some((s) => s.scopeType === 'GLOBAL' && s.roleCode === 'SYSTEM_ADMIN')
  );
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const required = this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) {
      return true;
    }

    const req = context.switchToHttp().getRequest<{ actor?: ActorPrincipal }>();
    if (!req.actor) {
      throw new UnauthorizedError();
    }

    const actor = req.actor;
    // Verified GLOBAL SUPERADMIN has full unrestricted access across all ERP modules and actions
    if (actorHasVerifiedSuperAdminScope(actor)) {
      return true;
    }

    const verifiedGlobalAdmin = actorHasVerifiedGlobalAdminScope(actor);

    const missing = required.filter((perm) => {
      if (actor.permissions.has(perm)) {
        return false;
      }
      // Never grant a blanket global-admin bypass for clinical, financial, HR, or customer-self capabilities
      if (verifiedGlobalAdmin && !isRestrictedFromAdminBypass(perm)) {
        return false;
      }
      return true;
    });

    if (missing.length > 0) {
      throw new ForbiddenError(`Missing required permission(s): ${missing.join(', ')}`);
    }

    return true;
  }
}
