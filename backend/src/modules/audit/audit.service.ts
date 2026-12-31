import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { isVerifiedSuperAdmin, type ActorPrincipal } from '../../common/context/request-context';
import { ForbiddenScopeError } from '../../common/errors/domain.errors';
import {
  buildPaginatedResult,
  PaginatedResult,
  PaginationQueryDto,
} from '../../common/pagination/pagination.dto';
import { DatabaseService, DbClient } from '../../infrastructure/database/database.service';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'accesstoken',
  'refreshtoken',
  'secret',
  'apikey',
  'servicerolekey',
  'cardnumber',
  'cvv',
  'cvc',
  'pin',
  'prescriptiondocument',
  'clinicalnotes',
  'authorization',
]);

export function redactSensitiveMetadata(input: unknown): unknown {
  if (input === null || input === undefined) return null;
  if (Array.isArray(input)) {
    return input.map((item) => redactSensitiveMetadata(item));
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      const normalized = k.toLowerCase().replace(/[_-]/g, '');
      if (SENSITIVE_KEYS.has(normalized)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitiveMetadata(v);
      }
    }
    return out;
  }
  return input;
}

export interface AuditEntryInput {
  actor?: ActorPrincipal;
  actorUserId?: string;
  actorRoles?: string[];
  action: string;
  resourceType: string;
  resourceId?: string;
  organizationId?: string | null;
  locationId?: string | null;
  correlationId?: string;
  ipAddress?: string;
  beforeState?: unknown;
  afterState?: unknown;
}

export interface AuditLogRow {
  id: string;
  actor_user_id: string | null;
  actor_roles: string[];
  action: string;
  resource_type: string;
  resource_id: string | null;
  organization_id: string | null;
  location_id: string | null;
  correlation_id: string | null;
  ip_address: string | null;
  before_state: unknown;
  after_state: unknown;
  created_at: string;
}

@Injectable()
export class AuditService {
  constructor(private readonly db: DatabaseService) {}

  async record(input: AuditEntryInput, txClient?: PoolClient): Promise<void> {
    const runner: DbClient = txClient ?? this.db;
    const actorUserId = input.actor?.userId ?? input.actorUserId ?? null;
    const actorRoles = input.actor?.roles ?? input.actorRoles ?? [];
    const safeBefore = input.beforeState ? redactSensitiveMetadata(input.beforeState) : null;
    const safeAfter = input.afterState ? redactSensitiveMetadata(input.afterState) : null;

    await runner.query(
      `INSERT INTO audit_logs (
         actor_user_id, actor_roles, action, resource_type, resource_id,
         organization_id, location_id, correlation_id, ip_address, before_state, after_state
       ) VALUES ($1, $2::jsonb, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb)`,
      [
        actorUserId,
        JSON.stringify(actorRoles),
        input.action,
        input.resourceType,
        input.resourceId ?? null,
        input.organizationId ?? null,
        input.locationId ?? null,
        input.correlationId ?? null,
        input.ipAddress ?? null,
        safeBefore ? JSON.stringify(safeBefore) : null,
        safeAfter ? JSON.stringify(safeAfter) : null,
      ],
    );
  }

  async queryLogs(
    actor: ActorPrincipal,
    query: PaginationQueryDto & {
      resourceType?: string;
      resourceId?: string;
      action?: string;
      organizationId?: string;
    },
  ): Promise<PaginatedResult<AuditLogRow>> {
    const orgIds = actor.scopes
      .map((s) => s.organizationId)
      .filter((id): id is string => Boolean(id));

    const hasGlobalRead = actor.isGlobalAdmin || isVerifiedSuperAdmin(actor);

    if (!hasGlobalRead) {
      if (query.organizationId && !orgIds.includes(query.organizationId)) {
        throw new ForbiddenScopeError('Cannot query audit logs outside your organization');
      }
      if (orgIds.length === 0) {
        throw new ForbiddenScopeError('Organization scope required to view audit logs');
      }
    }

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (!hasGlobalRead) {
      params.push(orgIds);
      conditions.push(`organization_id = ANY($${params.length}::uuid[])`);
    }
    if (query.organizationId) {
      params.push(query.organizationId);
      conditions.push(`organization_id = $${params.length}`);
    }
    if (query.resourceType) {
      params.push(query.resourceType);
      conditions.push(`resource_type = $${params.length}`);
    }
    if (query.resourceId) {
      params.push(query.resourceId);
      conditions.push(`resource_id = $${params.length}`);
    }
    if (query.action) {
      params.push(query.action);
      conditions.push(`action = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (query.page - 1) * query.limit;

    return this.db.withActorTransaction(actor, async (client) => {
      const countRes = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM audit_logs ${whereClause}`,
        params,
      );
      const total = Number(countRes.rows[0]?.count || 0);

      const listParams = [...params, query.limit, offset];
      const rowsRes = await client.query<AuditLogRow>(
        `SELECT id, actor_user_id, actor_roles, action, resource_type, resource_id,
                organization_id, location_id, correlation_id, ip_address,
                before_state, after_state, created_at
         FROM audit_logs
         ${whereClause}
         ORDER BY created_at DESC
         LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
        listParams,
      );

      return buildPaginatedResult(rowsRes.rows, total, query.page, query.limit);
    });
  }
}
