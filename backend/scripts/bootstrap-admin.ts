import { Client } from 'pg';
import * as dotenv from 'dotenv';

dotenv.config();

/**
 * Secure CLI-only bootstrap administrator provisioning script.
 * Controlled strictly by environment variables; never exposed as a public HTTP endpoint.
 */
async function bootstrapAdmin(): Promise<void> {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL;
  const fullName = process.env.BOOTSTRAP_ADMIN_FULL_NAME || 'CareGrid System Administrator';
  const externalAuthId = process.env.BOOTSTRAP_ADMIN_EXTERNAL_ID || null;
  const connectionString = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;

  if (!email) {
    throw new Error('BOOTSTRAP_ADMIN_EMAIL environment variable is required');
  }
  if (!connectionString) {
    throw new Error('DATABASE_URL or DIRECT_DATABASE_URL must be configured');
  }

  const client = new Client({
    connectionString,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  });
  await client.connect();

  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL app.bypass_rls = 'true'`);

    const roleRes = await client.query<{ id: string }>(
      `SELECT id FROM roles WHERE code = 'SYSTEM_ADMIN' LIMIT 1`,
    );
    if (roleRes.rows.length === 0) {
      throw new Error('SYSTEM_ADMIN role not found. Run db:seed first.');
    }
    const adminRoleId = roleRes.rows[0]!.id;

    const existingUser = await client.query<{ id: string }>(
      `SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [email],
    );

    let userId: string;
    if (existingUser.rows.length > 0) {
      userId = existingUser.rows[0]!.id;
      await client.query(
        `UPDATE users SET status = 'ACTIVE', external_auth_id = COALESCE($2, external_auth_id) WHERE id = $1`,
        [userId, externalAuthId],
      );
    } else {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO users (external_auth_id, email, full_name, user_type, status, mfa_enabled)
         VALUES ($1, LOWER($2), $3, 'STAFF', 'ACTIVE', TRUE)
         RETURNING id`,
        [externalAuthId, email, fullName],
      );
      userId = inserted.rows[0]!.id;
    }

    const existingAssign = await client.query<{ id: string }>(
      `SELECT id FROM user_role_assignments
       WHERE user_id = $1 AND role_id = $2 AND scope_type = 'GLOBAL' AND is_active = TRUE`,
      [userId, adminRoleId],
    );

    if (existingAssign.rows.length === 0) {
      await client.query(
        `INSERT INTO user_role_assignments (user_id, role_id, scope_type)
         VALUES ($1, $2, 'GLOBAL')`,
        [userId, adminRoleId],
      );
    }

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_roles, action, resource_type, resource_id, after_state)
       VALUES ($1::uuid, '["SYSTEM"]'::jsonb, 'BOOTSTRAP_ADMIN_PROVISIONED', 'user', $1::text, $2::jsonb)`,
      [userId, JSON.stringify({ email, scopeType: 'GLOBAL' })],
    );

    await client.query('COMMIT');
    console.log(
      `Bootstrap SYSTEM_ADMIN provisioned successfully: userId=${userId}, email=${email}`,
    );
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

bootstrapAdmin().catch((err) => {
  console.error('Bootstrap admin failed:', err);
  process.exit(1);
});
