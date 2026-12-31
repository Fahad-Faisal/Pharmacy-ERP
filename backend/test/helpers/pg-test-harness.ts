import { ValidationPipe } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { SignJWT } from 'jose';
import { Pool } from 'pg';
import * as fs from 'fs';
import * as path from 'path';
import { AppModule } from '../../src/app.module';
import { seedDatabase } from '../../scripts/seed';

export const TEST_JWT_SECRET = 'caregrid-test-only-jwt-secret-minimum-32-chars-2026';

export async function signTestJwt(sub: string, email: string): Promise<string> {
  const key = new TextEncoder().encode(TEST_JWT_SECRET);
  return new SignJWT({ email, role: 'authenticated' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(sub)
    .setIssuer('https://test.supabase.local/auth/v1')
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);
}

export async function applyAllMigrationsForTest(connectionString: string): Promise<void> {
  const pool = new Pool({ connectionString });
  try {
    const migrationsDir = path.resolve(__dirname, '../../migrations');
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    await pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(255) PRIMARY KEY,
        checksum VARCHAR(128) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const applied = await pool.query<{ version: string }>(`SELECT version FROM schema_migrations`);
    const done = new Set(applied.rows.map((r) => r.version));

    for (const file of files) {
      if (done.has(file)) continue;
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      await pool.query('BEGIN');
      try {
        await pool.query(sql);
        await pool.query(`INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)`, [
          file,
          'test',
        ]);
        await pool.query('COMMIT');
      } catch (err) {
        await pool.query('ROLLBACK');
        throw err;
      }
    }
  } finally {
    await pool.end();
  }
  await seedDatabase(connectionString);
}

export async function createTestApp(): Promise<NestFastifyApplication> {
  process.env.NODE_ENV = 'test';
  process.env.AUTH_JWT_MODE = 'hs256';
  process.env.SUPABASE_JWT_SECRET = TEST_JWT_SECRET;
  process.env.SUPABASE_JWT_ISSUER = 'https://test.supabase.local/auth/v1';
  process.env.SUPABASE_JWT_AUDIENCE = 'authenticated';
  process.env.ENABLE_OUTBOX_WORKER = 'false';
  process.env.REDIS_ENABLED = 'false';
  process.env.STORAGE_PROVIDER = 'local';
  process.env.STORAGE_LOCAL_DIR = '.local-storage-test';

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

export async function provisionTestUserWithRole(
  pool: Pool,
  params: {
    email: string;
    fullName: string;
    userType: 'CUSTOMER' | 'STAFF' | 'PARTNER_USER' | 'RIDER' | 'SYSTEM';
    roleCode: string;
    scopeType: 'GLOBAL' | 'ORGANIZATION' | 'LOCATION' | 'PARTNER' | 'SELF';
    organizationId?: string;
    locationId?: string;
  },
): Promise<{ userId: string; externalAuthId: string; token: string }> {
  const externalAuthId = `ext-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const userRes = await pool.query<{ id: string }>(
    `INSERT INTO users (external_auth_id, email, full_name, user_type, status)
     VALUES ($1, $2, $3, $4, 'ACTIVE') RETURNING id`,
    [externalAuthId, params.email, params.fullName, params.userType],
  );
  const userId = userRes.rows[0]!.id;

  const roleRes = await pool.query<{ id: string }>(`SELECT id FROM roles WHERE code = $1`, [
    params.roleCode,
  ]);
  await pool.query(
    `INSERT INTO user_role_assignments (user_id, role_id, scope_type, organization_id, location_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      userId,
      roleRes.rows[0]!.id,
      params.scopeType,
      params.organizationId ?? null,
      params.locationId ?? null,
    ],
  );

  if (params.userType === 'CUSTOMER') {
    await pool.query(`INSERT INTO customer_profiles (user_id, customer_code) VALUES ($1, $2)`, [
      userId,
      `CUST-${userId.slice(0, 8).toUpperCase()}`,
    ]);
  }

  const token = await signTestJwt(externalAuthId, params.email);
  return { userId, externalAuthId, token };
}
