import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { createRemoteJWKSet, jwtVerify, JWTPayload } from 'jose';
import { IS_PUBLIC_KEY } from '../decorators/auth.decorators';
import { UnauthorizedError } from '../errors/domain.errors';
import type { ActorPrincipal, RoleScopeAssignment } from '../context/request-context';
import type { AppConfig } from '../../config/app.config';
import { DatabaseService } from '../../infrastructure/database/database.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private jwksClient: ReturnType<typeof createRemoteJWKSet> | null = null;

  constructor(
    private readonly reflector: Reflector,
    private readonly configService: ConfigService,
    private readonly db: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
      actor?: ActorPrincipal;
    }>();

    const authHeader = request.headers.authorization;
    const token =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : '';

    if (!token) {
      throw new UnauthorizedError('Missing Bearer access token');
    }

    const payload = await this.verifyJwt(token);
    const subject = payload.sub;
    if (!subject) {
      throw new UnauthorizedError('Token missing subject claim');
    }

    const actor = await this.hydratePrincipal(subject);
    request.actor = actor;
    return true;
  }

  private async verifyJwt(token: string): Promise<JWTPayload> {
    const authCfg = this.configService.get<AppConfig['auth']>('app.auth');
    if (!authCfg) {
      throw new UnauthorizedError('Auth configuration unavailable');
    }

    const verifyOpts = {
      issuer: authCfg.issuer || undefined,
      audience: authCfg.audience || undefined,
    };

    // 1. Try JWKS asymmetric verification first if configured
    if ((authCfg.jwtMode === 'jwks' || authCfg.jwtMode === 'hybrid') && authCfg.jwksUri) {
      try {
        if (!this.jwksClient) {
          this.jwksClient = createRemoteJWKSet(new URL(authCfg.jwksUri));
        }
        const verified = await jwtVerify(token, this.jwksClient, verifyOpts);
        return verified.payload;
      } catch (err) {
        if (authCfg.jwtMode === 'jwks') {
          throw new UnauthorizedError('Invalid or expired access token');
        }
        // In hybrid mode, fall through to HS256 check only if jwtSecret is set
        if (!authCfg.jwtSecret) {
          throw new UnauthorizedError(
            `Token verification failed: ${err instanceof Error ? err.message : 'invalid token'}`,
          );
        }
      }
    }

    // 2. HS256 verification (for Supabase HS256 projects or local/test mode)
    if (authCfg.jwtSecret) {
      try {
        const secretBytes = new TextEncoder().encode(authCfg.jwtSecret);
        const verified = await jwtVerify(token, secretBytes, verifyOpts);
        return verified.payload;
      } catch {
        throw new UnauthorizedError('Invalid or expired access token');
      }
    }

    throw new UnauthorizedError('No JWT verification key material configured');
  }

  private async hydratePrincipal(subject: string): Promise<ActorPrincipal> {
    const userRes = await this.db.query<{
      id: string;
      external_auth_id: string | null;
      email: string;
      full_name: string;
      user_type: ActorPrincipal['userType'];
      status: string;
    }>(
      `SELECT id, external_auth_id, email, full_name, user_type, status
       FROM users
       WHERE external_auth_id = $1 OR id::text = $1
       LIMIT 1`,
      [subject],
    );

    if (userRes.rows.length === 0) {
      throw new UnauthorizedError('User account is not provisioned in CareGrid ERP');
    }

    const user = userRes.rows[0]!;
    if (user.status !== 'ACTIVE') {
      throw new UnauthorizedError(`User account status is ${user.status}`);
    }

    const roleRes = await this.db.query<{
      role_code: string;
      scope_type: RoleScopeAssignment['scopeType'];
      organization_id: string | null;
      location_id: string | null;
      permission_code: string | null;
    }>(
      `SELECT r.code AS role_code,
              ura.scope_type,
              ura.organization_id,
              ura.location_id,
              p.code AS permission_code
       FROM user_role_assignments ura
       JOIN roles r ON r.id = ura.role_id
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
       LEFT JOIN permissions p ON p.id = rp.permission_id
       WHERE ura.user_id = $1
         AND ura.is_active = TRUE
         AND (ura.expires_at IS NULL OR ura.expires_at > NOW())`,
      [user.id],
    );

    const roles = new Set<string>();
    const permissions = new Set<string>();
    const scopeMap = new Map<string, RoleScopeAssignment>();

    for (const row of roleRes.rows) {
      roles.add(row.role_code);
      if (row.permission_code) {
        permissions.add(row.permission_code);
      }
      const scopeKey = `${row.role_code}:${row.scope_type}:${row.organization_id || ''}:${row.location_id || ''}`;
      if (!scopeMap.has(scopeKey)) {
        scopeMap.set(scopeKey, {
          roleCode: row.role_code,
          scopeType: row.scope_type,
          organizationId: row.organization_id,
          locationId: row.location_id,
        });
      }
    }

    const scopes = Array.from(scopeMap.values());
    const isSuperAdmin =
      roles.has('SUPERADMIN') &&
      scopes.some((s) => s.scopeType === 'GLOBAL' && s.roleCode === 'SUPERADMIN');
    const isGlobalAdmin =
      isSuperAdmin ||
      (roles.has('SYSTEM_ADMIN') &&
        scopes.some((s) => s.scopeType === 'GLOBAL' && s.roleCode === 'SYSTEM_ADMIN'));

    return {
      userId: user.id,
      externalAuthId: user.external_auth_id,
      email: user.email,
      fullName: user.full_name,
      userType: user.user_type,
      roles: Array.from(roles),
      permissions,
      scopes,
      isGlobalAdmin,
      isSuperAdmin,
    };
  }
}
