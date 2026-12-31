import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { isVerifiedSuperAdmin, type ActorPrincipal } from '../../common/context/request-context';
import type { AppConfig } from '../../config/app.config';

export interface DbClient {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
}

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy, DbClient {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: Pool;

  constructor(private readonly configService: ConfigService) {
    const db = this.configService.get<AppConfig['database']>('app.database');
    this.pool = new Pool({
      connectionString: db?.url || process.env.DATABASE_URL,
      max: db?.poolMax ?? 20,
      ssl: db?.ssl ? { rejectUnauthorized: false } : undefined,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });
  }

  async onModuleInit(): Promise<void> {
    if (process.env.SKIP_DB_CONNECT_ON_BOOT === 'true') {
      return;
    }
    try {
      await this.pool.query('SELECT 1');
      this.logger.log('PostgreSQL connection pool initialized');
    } catch (error) {
      this.logger.warn(
        `Database initial probe failed (will retry on requests): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> {
    return this.pool.query<T>(text, params);
  }

  async withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // System internal transaction after server-side guard checks
      await client.query(`SET LOCAL app.bypass_rls = 'true'`);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async withActorTransaction<T>(
    actor: ActorPrincipal,
    fn: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [actor.userId]);
      const superAdmin = isVerifiedSuperAdmin(actor);
      const verifiedSystemAdmin =
        actor.isGlobalAdmin &&
        actor.scopes.some((s) => s.scopeType === 'GLOBAL' && s.roleCode === 'SYSTEM_ADMIN');
      const bypass = superAdmin || actor.userType !== 'CUSTOMER' ? 'true' : 'false';
      const primaryRole = superAdmin
        ? 'SUPERADMIN'
        : verifiedSystemAdmin
          ? 'SYSTEM_ADMIN'
          : (actor.roles.find((r) => r !== 'SUPERADMIN' && r !== 'SYSTEM_ADMIN') ?? '');
      await client.query(`SELECT set_config('app.bypass_rls', $1, true)`, [bypass]);
      await client.query(`SELECT set_config('app.is_superadmin', $1, true)`, [
        superAdmin ? 'true' : 'false',
      ]);
      await client.query(`SELECT set_config('app.current_role', $1, true)`, [primaryRole]);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }
}
