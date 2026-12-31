import { Client } from 'pg';
import * as dotenv from 'dotenv';

dotenv.config();

/**
 * LOCAL DEVELOPMENT ONLY — Provisions one demo user per CareGrid RBAC role
 * (Superadmin, Pharmacist, Warehouse Manager, Warehouse Staff, Procurement Officer, Finance Manager,
 * HR Manager, Dispatcher, Rider, Partner Manager, Operations Manager) in Supabase Auth
 * and links them to scoped CareGrid PostgreSQL RBAC assignments so you can explore every role.
 *
 * Strictly aborts if NODE_ENV === 'production'.
 * Never hardcodes credentials — reads DEMO_USERS_PASSWORD from env.
 */

interface DemoRoleSpec {
  email: string;
  fullName: string;
  userType: 'STAFF' | 'PARTNER_USER' | 'RIDER';
  roleCode: string;
  scopeType: 'GLOBAL' | 'ORGANIZATION' | 'LOCATION' | 'PARTNER' | 'SELF';
}

const DEMO_ROLES: DemoRoleSpec[] = [
  { email: 'superadmin@caregrid.local', fullName: 'CareGrid Super Administrator', userType: 'STAFF', roleCode: 'SUPERADMIN', scopeType: 'GLOBAL' },
  { email: 'pharmacist@caregrid.local', fullName: 'Dr. Nusrat Jahan (Pharmacist)', userType: 'STAFF', roleCode: 'PHARMACIST', scopeType: 'ORGANIZATION' },
  { email: 'warehouse.manager@caregrid.local', fullName: 'Kamrul Hasan (Warehouse Mgr)', userType: 'STAFF', roleCode: 'WAREHOUSE_MANAGER', scopeType: 'LOCATION' },
  { email: 'warehouse.staff@caregrid.local', fullName: 'Rakib Ahmed (Warehouse Staff)', userType: 'STAFF', roleCode: 'WAREHOUSE_STAFF', scopeType: 'LOCATION' },
  { email: 'procurement@caregrid.local', fullName: 'Farhana Akter (Procurement)', userType: 'STAFF', roleCode: 'PROCUREMENT_OFFICER', scopeType: 'ORGANIZATION' },
  { email: 'finance@caregrid.local', fullName: 'Mahmudul Islam (Finance Mgr)', userType: 'STAFF', roleCode: 'FINANCE_MANAGER', scopeType: 'ORGANIZATION' },
  { email: 'hr@caregrid.local', fullName: 'Sadia Afrin (HR Manager)', userType: 'STAFF', roleCode: 'HR_MANAGER', scopeType: 'ORGANIZATION' },
  { email: 'dispatcher@caregrid.local', fullName: 'Tanvir Hossain (Dispatcher)', userType: 'STAFF', roleCode: 'DISPATCHER', scopeType: 'LOCATION' },
  { email: 'rider@caregrid.local', fullName: 'Sohel Rana (Delivery Rider)', userType: 'RIDER', roleCode: 'RIDER', scopeType: 'SELF' },
  { email: 'partner@caregrid.local', fullName: 'Dhaka Care Pharmacy (Partner)', userType: 'PARTNER_USER', roleCode: 'PARTNER_MANAGER', scopeType: 'ORGANIZATION' },
  { email: 'ops@caregrid.local', fullName: 'Imran Chowdhury (Ops Manager)', userType: 'STAFF', roleCode: 'OPS_MANAGER', scopeType: 'ORGANIZATION' },
];

async function ensureSupabaseUser(
  supabaseUrl: string,
  serviceRoleKey: string,
  email: string,
  password: string,
  fullName: string,
): Promise<string> {
  const base = supabaseUrl.replace(/\/+$/, '');
  const createRes = await fetch(`${base}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    }),
  });

  if (createRes.ok) {
    const created = (await createRes.json()) as { id: string };
    return created.id;
  }

  // If user already exists, look them up via admin list endpoint
  const listRes = await fetch(`${base}/auth/v1/admin/users?page=1&per_page=200`, {
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    },
  });
  if (!listRes.ok) {
    throw new Error(`Supabase Admin API failed (${listRes.status}) while provisioning ${email}`);
  }
  const listJson = (await listRes.json()) as { users?: Array<{ id: string; email?: string }> };
  const found = listJson.users?.find((u) => u.email?.toLowerCase() === email.toLowerCase());
  if (!found) {
    throw new Error(`Could not create or locate Supabase Auth user for ${email}`);
  }
  return found.id;
}

async function seedDemoRoles(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('seed:demo-roles is strictly prohibited when NODE_ENV=production');
  }

  const connectionString = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const demoPassword = process.env.DEMO_USERS_PASSWORD;

  if (!connectionString) throw new Error('DATABASE_URL or DIRECT_DATABASE_URL is required');
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured in backend .env');
  }
  if (!demoPassword || demoPassword.length < 8) {
    throw new Error(
      'Set DEMO_USERS_PASSWORD (min 8 chars) in your terminal before running npm run seed:demo-roles',
    );
  }

  const client = new Client({
    connectionString,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  });
  await client.connect();

  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL app.bypass_rls = 'true'`);

    const orgRes = await client.query<{ id: string }>(
      `SELECT id FROM organizations WHERE code = 'CAREGRID-BD' LIMIT 1`,
    );
    const locRes = await client.query<{ id: string }>(
      `SELECT id FROM locations WHERE code = 'WH-DHK-01' LIMIT 1`,
    );
    const orgId = orgRes.rows[0]?.id ?? null;
    const locId = locRes.rows[0]?.id ?? null;
    if (!orgId || !locId) {
      throw new Error('Default CAREGRID-BD org or WH-DHK-01 warehouse missing. Run npm run db:seed first.');
    }

    for (const spec of DEMO_ROLES) {
      const externalAuthId = await ensureSupabaseUser(
        supabaseUrl,
        serviceRoleKey,
        spec.email,
        demoPassword,
        spec.fullName,
      );

      const roleRes = await client.query<{ id: string }>(
        `SELECT id FROM roles WHERE code = $1 LIMIT 1`,
        [spec.roleCode],
      );
      if (roleRes.rows.length === 0) {
        throw new Error(`Role ${spec.roleCode} missing. Run npm run db:seed first.`);
      }
      const roleId = roleRes.rows[0]!.id;

      const userRes = await client.query<{ id: string }>(
        `INSERT INTO users (external_auth_id, email, full_name, user_type, status)
         VALUES ($1, LOWER($2), $3, $4, 'ACTIVE')
         ON CONFLICT (email) DO UPDATE
         SET external_auth_id = EXCLUDED.external_auth_id,
             full_name = EXCLUDED.full_name,
             user_type = EXCLUDED.user_type,
             status = 'ACTIVE'
         RETURNING id`,
        [externalAuthId, spec.email, spec.fullName, spec.userType],
      );
      const userId = userRes.rows[0]!.id;

      const assignOrg = spec.scopeType === 'ORGANIZATION' || spec.scopeType === 'PARTNER' ? orgId : null;
      const assignLoc = spec.scopeType === 'LOCATION' ? locId : null;

      const existing = await client.query<{ id: string }>(
        `SELECT id FROM user_role_assignments
         WHERE user_id = $1 AND role_id = $2 AND scope_type = $3 AND is_active = TRUE`,
        [userId, roleId, spec.scopeType],
      );
      if (existing.rows.length === 0) {
        await client.query(
          `INSERT INTO user_role_assignments (user_id, role_id, scope_type, organization_id, location_id)
           VALUES ($1, $2, $3, $4, $5)`,
          [userId, roleId, spec.scopeType, assignOrg, assignLoc],
        );
      }

      console.log(`Provisioned ${spec.roleCode.padEnd(20)} -> ${spec.email}`);
    }

    await client.query('COMMIT');
    console.log(
      `\nAll ${DEMO_ROLES.length} CareGrid demo role accounts are ready! Sign in at http://localhost:3001/login.`,
    );
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

seedDemoRoles().catch((err) => {
  console.error('Demo role provisioning failed:', err);
  process.exit(1);
});
