import { Injectable } from '@nestjs/common';
import {
  ActorPrincipal,
  hasOrganizationScope,
  isVerifiedSuperAdmin,
  RequestContext,
} from '../../common/context/request-context';
import {
  ConflictError,
  ForbiddenError,
  ForbiddenScopeError,
  NotFoundError,
  ValidationDomainError,
} from '../../common/errors/domain.errors';
import { buildPaginatedResult, PaginatedResult } from '../../common/pagination/pagination.dto';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { AuditService } from '../audit/audit.service';
import {
  AssignRoleDto,
  CreateRoleDto,
  CreateUserDto,
  ListUsersQueryDto,
  RegisterCustomerDto,
  UpdateRoleDto,
  UpdateSelfProfileDto,
  UpdateUserDto,
  UpdateUserStatusDto,
} from './dto/identity.dto';

export interface UserSummary {
  id: string;
  email: string;
  phone: string | null;
  fullName: string;
  userType: string;
  status: string;
  mfaEnabled: boolean;
  createdAt: string;
}

@Injectable()
export class IdentityService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  getCurrentProfile(actor: ActorPrincipal) {
    return {
      userId: actor.userId,
      externalAuthId: actor.externalAuthId,
      email: actor.email,
      fullName: actor.fullName,
      userType: actor.userType,
      roles: actor.roles,
      permissions: Array.from(actor.permissions),
      scopes: actor.scopes,
      isGlobalAdmin: actor.isGlobalAdmin,
      isSuperAdmin: isVerifiedSuperAdmin(actor),
    };
  }

  /**
   * Public registration ONLY provisions a CUSTOMER user with SELF-scoped CUSTOMER role.
   * Never accepts roles, scopes, or administrative flags from the client.
   */
  async registerCustomer(dto: RegisterCustomerDto, ipAddress?: string): Promise<UserSummary> {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string }>(
        `SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
        [dto.email],
      );
      if (existing.rows.length > 0) {
        throw new ConflictError('An account with this email already exists');
      }

      const userRes = await client.query<{
        id: string;
        email: string;
        phone: string | null;
        full_name: string;
        user_type: string;
        status: string;
        mfa_enabled: boolean;
        created_at: string;
      }>(
        `INSERT INTO users (external_auth_id, email, phone, full_name, user_type, status)
         VALUES ($1, LOWER($2), $3, $4, 'CUSTOMER', 'ACTIVE')
         RETURNING id, email, phone, full_name, user_type, status, mfa_enabled, created_at`,
        [dto.externalAuthId ?? null, dto.email, dto.phone ?? null, dto.fullName],
      );
      const user = userRes.rows[0]!;

      const roleRes = await client.query<{ id: string }>(
        `SELECT id FROM roles WHERE code = 'CUSTOMER' LIMIT 1`,
      );
      if (roleRes.rows.length === 0) {
        throw new Error('System role CUSTOMER is not seeded');
      }

      await client.query(
        `INSERT INTO user_role_assignments (user_id, role_id, scope_type)
         VALUES ($1, $2, 'SELF')`,
        [user.id, roleRes.rows[0]!.id],
      );

      await client.query(
        `INSERT INTO customer_profiles (user_id, customer_code)
         VALUES ($1, $2)`,
        [user.id, `CUST-${user.id.slice(0, 8).toUpperCase()}`],
      );

      await client.query(
        `INSERT INTO security_events (user_id, event_type, ip_address, details)
         VALUES ($1, 'CUSTOMER_REGISTERED', $2, $3::jsonb)`,
        [user.id, ipAddress ?? null, JSON.stringify({ method: 'public_registration' })],
      );

      return {
        id: user.id,
        email: user.email,
        phone: user.phone,
        fullName: user.full_name,
        userType: user.user_type,
        status: user.status,
        mfaEnabled: user.mfa_enabled,
        createdAt: user.created_at,
      };
    });
  }

  async createUser(ctx: RequestContext, dto: CreateUserDto): Promise<UserSummary> {
    if (dto.userType === 'SYSTEM' && !ctx.actor.isGlobalAdmin && !isVerifiedSuperAdmin(ctx.actor)) {
      throw new ForbiddenError('Only global administrators may create SYSTEM accounts');
    }

    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string }>(
        `SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
        [dto.email],
      );
      if (existing.rows.length > 0) {
        throw new ConflictError('User with this email already exists');
      }

      const res = await client.query<{
        id: string;
        email: string;
        phone: string | null;
        full_name: string;
        user_type: string;
        status: string;
        mfa_enabled: boolean;
        created_at: string;
      }>(
        `INSERT INTO users (external_auth_id, email, phone, full_name, user_type, status, mfa_enabled)
         VALUES ($1, LOWER($2), $3, $4, $5, 'ACTIVE', $6)
         RETURNING id, email, phone, full_name, user_type, status, mfa_enabled, created_at`,
        [
          dto.externalAuthId ?? null,
          dto.email,
          dto.phone ?? null,
          dto.fullName,
          dto.userType,
          dto.mfaEnabled ?? false,
        ],
      );
      const user = res.rows[0]!;

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'USER_CREATED',
          resourceType: 'user',
          resourceId: user.id,
          correlationId: ctx.correlationId,
          ipAddress: ctx.ipAddress,
          afterState: { email: user.email, userType: user.user_type },
        },
        client,
      );

      return {
        id: user.id,
        email: user.email,
        phone: user.phone,
        fullName: user.full_name,
        userType: user.user_type,
        status: user.status,
        mfaEnabled: user.mfa_enabled,
        createdAt: user.created_at,
      };
    });
  }

  async assignRole(ctx: RequestContext, targetUserId: string, dto: AssignRoleDto) {
    // Privilege escalation prevention
    if (dto.roleCode === 'SUPERADMIN' && !isVerifiedSuperAdmin(ctx.actor)) {
      throw new ForbiddenError('Only a verified GLOBAL SUPERADMIN can assign SUPERADMIN');
    }
    if (
      (dto.roleCode === 'SYSTEM_ADMIN' || dto.scopeType === 'GLOBAL') &&
      !ctx.actor.isGlobalAdmin &&
      !isVerifiedSuperAdmin(ctx.actor)
    ) {
      throw new ForbiddenError(
        'Only global SUPERADMIN or SYSTEM_ADMIN can assign SYSTEM_ADMIN or GLOBAL scope',
      );
    }

    if (dto.scopeType === 'ORGANIZATION' || dto.scopeType === 'PARTNER') {
      if (!dto.organizationId) {
        throw new ValidationDomainError(
          'organizationId is required for ORGANIZATION/PARTNER scope',
        );
      }
      if (!hasOrganizationScope(ctx.actor, dto.organizationId)) {
        throw new ForbiddenScopeError('Cannot assign roles outside your organization scope');
      }
    }

    if (dto.scopeType === 'LOCATION' && !dto.locationId) {
      throw new ValidationDomainError('locationId is required for LOCATION scope');
    }

    return this.db.withTransaction(async (client) => {
      const userRes = await client.query<{ id: string }>(`SELECT id FROM users WHERE id = $1`, [
        targetUserId,
      ]);
      if (userRes.rows.length === 0) {
        throw new NotFoundError('User', targetUserId);
      }

      const roleRes = await client.query<{ id: string; code: string }>(
        `SELECT id, code FROM roles WHERE code = $1`,
        [dto.roleCode],
      );
      if (roleRes.rows.length === 0) {
        throw new NotFoundError('Role', dto.roleCode);
      }

      let orgId = dto.organizationId ?? null;
      if (dto.scopeType === 'LOCATION' && dto.locationId && !orgId) {
        const locRes = await client.query<{ organization_id: string }>(
          `SELECT organization_id FROM locations WHERE id = $1`,
          [dto.locationId],
        );
        if (locRes.rows.length === 0) {
          throw new NotFoundError('Location', dto.locationId);
        }
        orgId = locRes.rows[0]!.organization_id;
        if (!hasOrganizationScope(ctx.actor, orgId)) {
          throw new ForbiddenScopeError(
            'Cannot assign role to a location outside your organization',
          );
        }
      }

      const assignRes = await client.query<{ id: string }>(
        `INSERT INTO user_role_assignments (
           user_id, role_id, scope_type, organization_id, location_id, assigned_by
         ) VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [
          targetUserId,
          roleRes.rows[0]!.id,
          dto.scopeType,
          orgId,
          dto.locationId ?? null,
          ctx.actor.userId,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'ROLE_ASSIGNED',
          resourceType: 'user_role_assignment',
          resourceId: assignRes.rows[0]!.id,
          organizationId: orgId,
          locationId: dto.locationId ?? null,
          correlationId: ctx.correlationId,
          afterState: {
            targetUserId,
            roleCode: dto.roleCode,
            scopeType: dto.scopeType,
          },
        },
        client,
      );

      return {
        assignmentId: assignRes.rows[0]!.id,
        userId: targetUserId,
        roleCode: dto.roleCode,
        scopeType: dto.scopeType,
        organizationId: orgId,
        locationId: dto.locationId ?? null,
      };
    });
  }

  async updateUserStatus(
    ctx: RequestContext,
    targetUserId: string,
    dto: UpdateUserStatusDto,
  ): Promise<UserSummary> {
    if (targetUserId === ctx.actor.userId && dto.status !== 'ACTIVE') {
      throw new ForbiddenError('Administrators cannot deactivate their own active account');
    }

    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM users WHERE id = $1`,
        [targetUserId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('User', targetUserId);
      }

      if (!isVerifiedSuperAdmin(ctx.actor) && dto.status !== 'ACTIVE') {
        const superAdminTarget = await client.query<{ code: string }>(
          `SELECT r.code
           FROM user_role_assignments ura
           JOIN roles r ON r.id = ura.role_id
           WHERE ura.user_id = $1 AND ura.is_active = TRUE AND r.code = 'SUPERADMIN'
           LIMIT 1`,
          [targetUserId],
        );
        if (superAdminTarget.rows.length > 0) {
          throw new ForbiddenError(
            'Only a verified GLOBAL SUPERADMIN can suspend or deactivate a SUPERADMIN account',
          );
        }
      }

      const updated = await client.query<{
        id: string;
        email: string;
        phone: string | null;
        full_name: string;
        user_type: string;
        status: string;
        mfa_enabled: boolean;
        created_at: string;
      }>(
        `UPDATE users
         SET status = $2,
             deactivated_at = CASE WHEN $2 = 'DEACTIVATED' THEN NOW() ELSE NULL END
         WHERE id = $1
         RETURNING id, email, phone, full_name, user_type, status, mfa_enabled, created_at`,
        [targetUserId, dto.status],
      );
      const u = updated.rows[0]!;

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'USER_STATUS_UPDATED',
          resourceType: 'user',
          resourceId: targetUserId,
          correlationId: ctx.correlationId,
          beforeState: { status: existing.rows[0]!.status },
          afterState: { status: dto.status },
        },
        client,
      );

      return {
        id: u.id,
        email: u.email,
        phone: u.phone,
        fullName: u.full_name,
        userType: u.user_type,
        status: u.status,
        mfaEnabled: u.mfa_enabled,
        createdAt: u.created_at,
      };
    });
  }

  async listUsers(
    actor: ActorPrincipal,
    query: ListUsersQueryDto,
  ): Promise<PaginatedResult<UserSummary>> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor)) {
      const orgIds = actor.scopes
        .map((s) => s.organizationId)
        .filter((id): id is string => Boolean(id));
      if (orgIds.length === 0) {
        throw new ForbiddenScopeError('Organization scope required to list users');
      }
      params.push(orgIds);
      conditions.push(
        `EXISTS (SELECT 1 FROM user_role_assignments ura WHERE ura.user_id = u.id AND ura.organization_id = ANY($${params.length}::uuid[]))`,
      );
    }

    if (query.userType) {
      params.push(query.userType);
      conditions.push(`u.user_type = $${params.length}`);
    }
    if (query.status) {
      params.push(query.status);
      conditions.push(`u.status = $${params.length}`);
    }
    if (query.search) {
      params.push(`%${query.search.trim()}%`);
      conditions.push(
        `(u.email ILIKE $${params.length} OR u.full_name ILIKE $${params.length} OR COALESCE(u.phone, '') ILIKE $${params.length})`,
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (query.page - 1) * query.limit;

    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM users u ${whereClause}`,
      params,
    );
    const total = Number(countRes.rows[0]?.count || 0);

    const rowsRes = await this.db.query<{
      id: string;
      email: string;
      phone: string | null;
      full_name: string;
      user_type: string;
      status: string;
      mfa_enabled: boolean;
      created_at: string;
    }>(
      `SELECT u.id, u.email, u.phone, u.full_name, u.user_type, u.status, u.mfa_enabled, u.created_at
       FROM users u
       ${whereClause}
       ORDER BY u.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, query.limit, offset],
    );

    return buildPaginatedResult(
      rowsRes.rows.map((u) => ({
        id: u.id,
        email: u.email,
        phone: u.phone,
        fullName: u.full_name,
        userType: u.user_type,
        status: u.status,
        mfaEnabled: u.mfa_enabled,
        createdAt: u.created_at,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async listRoles() {
    const res = await this.db.query(
      `SELECT r.id, r.code, r.name, r.description, r.is_system_role,
              COALESCE(json_agg(p.code) FILTER (WHERE p.code IS NOT NULL), '[]') AS permissions
       FROM roles r
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
       LEFT JOIN permissions p ON p.id = rp.permission_id
       GROUP BY r.id
       ORDER BY r.code ASC`,
    );
    return res.rows;
  }

  async listPermissions() {
    const res = await this.db.query(
      `SELECT id, code, module, description FROM permissions ORDER BY module ASC, code ASC`,
    );
    return res.rows;
  }

  async createRole(ctx: RequestContext, dto: CreateRoleDto) {
    if (!ctx.actor.isGlobalAdmin && !isVerifiedSuperAdmin(ctx.actor)) {
      throw new ForbiddenError('Only global SUPERADMIN or SYSTEM_ADMIN can define new roles');
    }

    return this.db.withTransaction(async (client) => {
      const exists = await client.query(`SELECT id FROM roles WHERE code = $1`, [dto.code]);
      if (exists.rows.length > 0) {
        throw new ConflictError(`Role ${dto.code} already exists`);
      }

      const roleRes = await client.query<{ id: string; code: string; name: string }>(
        `INSERT INTO roles (code, name, description, is_system_role)
         VALUES ($1, $2, $3, FALSE)
         RETURNING id, code, name`,
        [dto.code, dto.name, dto.description ?? null],
      );
      const role = roleRes.rows[0]!;

      if (dto.permissionCodes && dto.permissionCodes.length > 0) {
        await client.query(
          `INSERT INTO role_permissions (role_id, permission_id)
           SELECT $1, p.id FROM permissions p WHERE p.code = ANY($2::text[])`,
          [role.id, dto.permissionCodes],
        );
      }

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'ROLE_CREATED',
          resourceType: 'role',
          resourceId: role.id,
          correlationId: ctx.correlationId,
          afterState: { code: dto.code, permissionCodes: dto.permissionCodes ?? [] },
        },
        client,
      );

      return role;
    });
  }

  async getUserById(actor: ActorPrincipal, targetUserId: string) {
    const userRes = await this.db.query<{
      id: string;
      external_auth_id: string | null;
      email: string;
      phone: string | null;
      full_name: string;
      user_type: string;
      status: string;
      mfa_enabled: boolean;
      last_login_at: string | null;
      deactivated_at: string | null;
      created_at: string;
    }>(
      `SELECT id, external_auth_id, email, phone, full_name, user_type, status,
              mfa_enabled, last_login_at, deactivated_at, created_at
       FROM users WHERE id = $1`,
      [targetUserId],
    );
    if (userRes.rows.length === 0) {
      throw new NotFoundError('User', targetUserId);
    }
    const u = userRes.rows[0]!;

    const assignmentsRes = await this.db.query<{
      assignment_id: string;
      role_id: string;
      role_code: string;
      role_name: string;
      scope_type: string;
      organization_id: string | null;
      organization_name: string | null;
      location_id: string | null;
      location_name: string | null;
      is_active: boolean;
      created_at: string;
    }>(
      `SELECT ura.id AS assignment_id, ura.role_id, r.code AS role_code, r.name AS role_name,
              ura.scope_type, ura.organization_id, o.name AS organization_name,
              ura.location_id, l.name AS location_name, ura.is_active, ura.created_at
       FROM user_role_assignments ura
       JOIN roles r ON r.id = ura.role_id
       LEFT JOIN organizations o ON o.id = ura.organization_id
       LEFT JOIN locations l ON l.id = ura.location_id
       WHERE ura.user_id = $1 AND ura.is_active = TRUE
       ORDER BY ura.created_at DESC`,
      [targetUserId],
    );

    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor) && actor.userId !== targetUserId) {
      const actorOrgIds = new Set(
        actor.scopes.map((s) => s.organizationId).filter((id): id is string => Boolean(id)),
      );
      const sharesOrg = assignmentsRes.rows.some(
        (a) => a.organization_id && actorOrgIds.has(a.organization_id),
      );
      if (!sharesOrg) {
        throw new ForbiddenScopeError('Cannot view user outside your organization scope');
      }
    }

    return {
      id: u.id,
      externalAuthId: u.external_auth_id,
      email: u.email,
      phone: u.phone,
      fullName: u.full_name,
      userType: u.user_type,
      status: u.status,
      mfaEnabled: u.mfa_enabled,
      lastLoginAt: u.last_login_at,
      deactivatedAt: u.deactivated_at,
      createdAt: u.created_at,
      roleAssignments: assignmentsRes.rows.map((a) => ({
        assignmentId: a.assignment_id,
        roleId: a.role_id,
        roleCode: a.role_code,
        roleName: a.role_name,
        scopeType: a.scope_type,
        organizationId: a.organization_id,
        organizationName: a.organization_name,
        locationId: a.location_id,
        locationName: a.location_name,
        isActive: a.is_active,
        createdAt: a.created_at,
      })),
    };
  }

  async updateSelfProfile(ctx: RequestContext, dto: UpdateSelfProfileDto): Promise<UserSummary> {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{
        id: string;
        full_name: string;
        phone: string | null;
      }>(`SELECT id, full_name, phone FROM users WHERE id = $1`, [ctx.actor.userId]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('User', ctx.actor.userId);
      }

      const updated = await client.query<{
        id: string;
        email: string;
        phone: string | null;
        full_name: string;
        user_type: string;
        status: string;
        mfa_enabled: boolean;
        created_at: string;
      }>(
        `UPDATE users
         SET full_name = COALESCE($2, full_name),
             phone = COALESCE($3, phone)
         WHERE id = $1
         RETURNING id, email, phone, full_name, user_type, status, mfa_enabled, created_at`,
        [ctx.actor.userId, dto.fullName ?? null, dto.phone ?? null],
      );
      const u = updated.rows[0]!;

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'SELF_PROFILE_UPDATED',
          resourceType: 'user',
          resourceId: ctx.actor.userId,
          correlationId: ctx.correlationId,
          beforeState: { fullName: existing.rows[0]!.full_name, phone: existing.rows[0]!.phone },
          afterState: { fullName: u.full_name, phone: u.phone },
        },
        client,
      );

      return {
        id: u.id,
        email: u.email,
        phone: u.phone,
        fullName: u.full_name,
        userType: u.user_type,
        status: u.status,
        mfaEnabled: u.mfa_enabled,
        createdAt: u.created_at,
      };
    });
  }

  async updateUser(
    ctx: RequestContext,
    targetUserId: string,
    dto: UpdateUserDto,
  ): Promise<UserSummary> {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{
        id: string;
        full_name: string;
        phone: string | null;
        external_auth_id: string | null;
        mfa_enabled: boolean;
      }>(
        `SELECT id, full_name, phone, external_auth_id, mfa_enabled FROM users WHERE id = $1`,
        [targetUserId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('User', targetUserId);
      }

      if (!isVerifiedSuperAdmin(ctx.actor)) {
        const superAdminTarget = await client.query<{ code: string }>(
          `SELECT r.code
           FROM user_role_assignments ura
           JOIN roles r ON r.id = ura.role_id
           WHERE ura.user_id = $1 AND ura.is_active = TRUE AND r.code = 'SUPERADMIN'
           LIMIT 1`,
          [targetUserId],
        );
        if (superAdminTarget.rows.length > 0) {
          throw new ForbiddenError('Only a verified GLOBAL SUPERADMIN can edit a SUPERADMIN account');
        }
      }

      const updated = await client.query<{
        id: string;
        email: string;
        phone: string | null;
        full_name: string;
        user_type: string;
        status: string;
        mfa_enabled: boolean;
        created_at: string;
      }>(
        `UPDATE users
         SET full_name = COALESCE($2, full_name),
             phone = COALESCE($3, phone),
             external_auth_id = COALESCE($4, external_auth_id),
             mfa_enabled = COALESCE($5, mfa_enabled)
         WHERE id = $1
         RETURNING id, email, phone, full_name, user_type, status, mfa_enabled, created_at`,
        [
          targetUserId,
          dto.fullName ?? null,
          dto.phone ?? null,
          dto.externalAuthId ?? null,
          dto.mfaEnabled ?? null,
        ],
      );
      const u = updated.rows[0]!;

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'USER_UPDATED',
          resourceType: 'user',
          resourceId: targetUserId,
          correlationId: ctx.correlationId,
          beforeState: existing.rows[0],
          afterState: {
            fullName: u.full_name,
            phone: u.phone,
            mfaEnabled: u.mfa_enabled,
          },
        },
        client,
      );

      return {
        id: u.id,
        email: u.email,
        phone: u.phone,
        fullName: u.full_name,
        userType: u.user_type,
        status: u.status,
        mfaEnabled: u.mfa_enabled,
        createdAt: u.created_at,
      };
    });
  }

  async revokeRoleAssignment(ctx: RequestContext, targetUserId: string, assignmentId: string) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{
        id: string;
        user_id: string;
        role_code: string;
        scope_type: string;
        organization_id: string | null;
        location_id: string | null;
        is_active: boolean;
      }>(
        `SELECT ura.id, ura.user_id, r.code AS role_code, ura.scope_type,
                ura.organization_id, ura.location_id, ura.is_active
         FROM user_role_assignments ura
         JOIN roles r ON r.id = ura.role_id
         WHERE ura.id = $1 AND ura.user_id = $2`,
        [assignmentId, targetUserId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('RoleAssignment', assignmentId);
      }
      const row = existing.rows[0]!;

      if (row.role_code === 'SUPERADMIN' && !isVerifiedSuperAdmin(ctx.actor)) {
        throw new ForbiddenError('Only a verified GLOBAL SUPERADMIN can revoke SUPERADMIN');
      }
      if (
        (row.role_code === 'SYSTEM_ADMIN' || row.scope_type === 'GLOBAL') &&
        !ctx.actor.isGlobalAdmin &&
        !isVerifiedSuperAdmin(ctx.actor)
      ) {
        throw new ForbiddenError(
          'Only global SUPERADMIN or SYSTEM_ADMIN can revoke SYSTEM_ADMIN or GLOBAL scope',
        );
      }
      if (row.organization_id && !hasOrganizationScope(ctx.actor, row.organization_id)) {
        throw new ForbiddenScopeError('Cannot revoke roles outside your organization scope');
      }
      if (targetUserId === ctx.actor.userId && row.role_code === 'SUPERADMIN') {
        throw new ForbiddenError('Administrators cannot revoke their own SUPERADMIN role');
      }

      await client.query(
        `UPDATE user_role_assignments SET is_active = FALSE WHERE id = $1`,
        [assignmentId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'ROLE_REVOKED',
          resourceType: 'user_role_assignment',
          resourceId: assignmentId,
          organizationId: row.organization_id,
          locationId: row.location_id,
          correlationId: ctx.correlationId,
          beforeState: {
            targetUserId,
            roleCode: row.role_code,
            scopeType: row.scope_type,
            isActive: row.is_active,
          },
          afterState: { isActive: false },
        },
        client,
      );

      return { revoked: true, assignmentId, userId: targetUserId, roleCode: row.role_code };
    });
  }

  async updateRole(ctx: RequestContext, roleId: string, dto: UpdateRoleDto) {
    if (!ctx.actor.isGlobalAdmin && !isVerifiedSuperAdmin(ctx.actor)) {
      throw new ForbiddenError('Only global SUPERADMIN or SYSTEM_ADMIN can update roles');
    }

    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{
        id: string;
        code: string;
        name: string;
        description: string | null;
        is_system_role: boolean;
      }>(`SELECT id, code, name, description, is_system_role FROM roles WHERE id = $1`, [roleId]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('Role', roleId);
      }
      const role = existing.rows[0]!;
      if (role.is_system_role && !isVerifiedSuperAdmin(ctx.actor)) {
        throw new ForbiddenError('Only verified GLOBAL SUPERADMIN can modify system roles');
      }

      const updated = await client.query<{
        id: string;
        code: string;
        name: string;
        description: string | null;
        is_system_role: boolean;
      }>(
        `UPDATE roles
         SET name = COALESCE($2, name),
             description = COALESCE($3, description)
         WHERE id = $1
         RETURNING id, code, name, description, is_system_role`,
        [roleId, dto.name ?? null, dto.description ?? null],
      );

      if (dto.permissionCodes) {
        await client.query(`DELETE FROM role_permissions WHERE role_id = $1`, [roleId]);
        if (dto.permissionCodes.length > 0) {
          await client.query(
            `INSERT INTO role_permissions (role_id, permission_id)
             SELECT $1, p.id FROM permissions p WHERE p.code = ANY($2::text[])`,
            [roleId, dto.permissionCodes],
          );
        }
      }

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'ROLE_UPDATED',
          resourceType: 'role',
          resourceId: roleId,
          correlationId: ctx.correlationId,
          beforeState: { name: role.name, description: role.description },
          afterState: {
            name: updated.rows[0]!.name,
            description: updated.rows[0]!.description,
            permissionCodes: dto.permissionCodes,
          },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async deleteRole(ctx: RequestContext, roleId: string) {
    if (!ctx.actor.isGlobalAdmin && !isVerifiedSuperAdmin(ctx.actor)) {
      throw new ForbiddenError('Only global SUPERADMIN or SYSTEM_ADMIN can delete roles');
    }

    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{
        id: string;
        code: string;
        name: string;
        is_system_role: boolean;
      }>(`SELECT id, code, name, is_system_role FROM roles WHERE id = $1`, [roleId]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('Role', roleId);
      }
      const role = existing.rows[0]!;
      if (role.is_system_role) {
        throw new ConflictError(`System role ${role.code} cannot be deleted`);
      }

      const activeAssignments = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM user_role_assignments WHERE role_id = $1 AND is_active = TRUE`,
        [roleId],
      );
      if (Number(activeAssignments.rows[0]?.count || 0) > 0) {
        throw new ConflictError(
          `Cannot delete role ${role.code} while active user assignments exist`,
        );
      }

      await client.query(`DELETE FROM roles WHERE id = $1`, [roleId]);

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'ROLE_DELETED',
          resourceType: 'role',
          resourceId: roleId,
          correlationId: ctx.correlationId,
          beforeState: { code: role.code, name: role.name },
        },
        client,
      );

      return { deleted: true, id: roleId, code: role.code };
    });
  }

  async listSecurityEvents(actor: ActorPrincipal) {
    if (actor.isGlobalAdmin || isVerifiedSuperAdmin(actor)) {
      const res = await this.db.query(
        `SELECT id, user_id, event_type, ip_address, correlation_id, details, created_at
         FROM security_events
         ORDER BY created_at DESC
         LIMIT 100`,
      );
      return res.rows;
    }

    const orgIds = actor.scopes
      .map((s) => s.organizationId)
      .filter((id): id is string => Boolean(id));
    if (orgIds.length === 0) {
      throw new ForbiddenScopeError('Organization scope required to view security events');
    }

    const res = await this.db.query(
      `SELECT se.id, se.user_id, se.event_type, se.ip_address, se.correlation_id, se.details, se.created_at
       FROM security_events se
       WHERE se.user_id = $1
          OR EXISTS (
            SELECT 1 FROM user_role_assignments ura
            WHERE ura.user_id = se.user_id AND ura.organization_id = ANY($2::uuid[])
          )
       ORDER BY se.created_at DESC
       LIMIT 100`,
      [actor.userId, orgIds],
    );
    return res.rows;
  }
}
