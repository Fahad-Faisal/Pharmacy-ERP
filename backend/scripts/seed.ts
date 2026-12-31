import { Client } from 'pg';
import * as dotenv from 'dotenv';

dotenv.config();

const PERMISSIONS: Array<[string, string, string]> = [
  ['identity:users:read', 'identity', 'Read user profiles'],
  ['identity:users:manage', 'identity', 'Create and manage users'],
  ['identity:roles:read', 'identity', 'View roles and permissions'],
  ['identity:roles:assign', 'identity', 'Assign scoped roles'],
  ['identity:roles:manage', 'identity', 'Create custom roles'],
  ['organizations:read', 'organizations', 'Read organizations'],
  ['organizations:manage', 'organizations', 'Manage organizations'],
  ['locations:read', 'organizations', 'Read locations'],
  ['locations:manage', 'organizations', 'Manage warehouses, branches, pickup points'],
  ['catalog:read', 'catalog', 'Read medicine catalog'],
  ['catalog:manage', 'catalog', 'Manage medicine catalog'],
  ['catalog:substitutions:approve', 'catalog', 'Approve medicine substitution rules'],
  ['pricing:read', 'pricing', 'View centralized prices and history'],
  ['pricing:manage', 'pricing', 'Submit price lists and pricing updates'],
  ['pricing:approve', 'pricing', 'Approve centralized product prices'],
  ['inventory:read', 'inventory', 'View inventory balances and ledger'],
  ['inventory:manage', 'inventory', 'Manage warehouse bins'],
  ['inventory:receive', 'inventory', 'Receive stock into warehouse'],
  ['inventory:reserve', 'inventory', 'Reserve/release FEFO stock'],
  ['inventory:adjust:request', 'inventory', 'Request stock adjustments'],
  ['inventory:adjust:approve', 'inventory', 'Approve stock adjustments'],
  ['inventory:recall', 'inventory', 'Quarantine or recall batches'],
  ['inventory:transfer', 'inventory', 'Create and receive inter-location transfers'],
  ['procurement:read', 'procurement', 'View suppliers and POs'],
  ['procurement:manage', 'procurement', 'Manage suppliers and AP invoices'],
  ['procurement:po:create', 'procurement', 'Create purchase orders'],
  ['procurement:po:approve', 'procurement', 'Approve purchase orders'],
  ['procurement:receive', 'procurement', 'Receive goods via GRN'],
  ['customers:self', 'customers', 'Manage own customer/patient profile'],
  ['prescriptions:upload', 'prescriptions', 'Upload prescription documents'],
  ['prescriptions:read', 'prescriptions', 'Read authorized prescription metadata'],
  ['prescriptions:review', 'prescriptions', 'Pharmacist prescription review and approval'],
  ['orders:create', 'orders', 'Create customer orders'],
  ['orders:read', 'orders', 'Read own orders'],
  ['orders:read:all', 'orders', 'Read all operational orders'],
  ['orders:manage', 'orders', 'Manage operational order workflows'],
  ['orders:allocate', 'orders', 'Confirm availability and allocate FEFO fulfillment'],
  ['orders:decide', 'orders', 'Submit partial availability decisions'],
  ['orders:cancel', 'orders', 'Cancel orders'],
  ['orders:return', 'orders', 'Request order returns'],
  ['payments:create', 'payments', 'Create payment intents'],
  ['payments:capture', 'payments', 'Capture payment intents'],
  ['payments:manage', 'payments', 'Manage payments'],
  ['payments:refund', 'payments', 'Issue payment refunds'],
  ['partners:manage', 'partners', 'Manage partner onboarding, agreements, rules'],
  ['partners:approve', 'partners', 'Approve partners and settlements'],
  ['partners:settle', 'partners', 'Generate partner settlements'],
  ['warehouse:manage', 'warehouse-ops', 'Manage warehouse tasks'],
  ['warehouse:pick', 'warehouse-ops', 'Execute FEFO picking and packing'],
  ['warehouse:count', 'warehouse-ops', 'Execute cycle counts'],
  ['logistics:dispatch', 'logistics', 'Assign riders and dispatch deliveries'],
  ['logistics:deliver', 'logistics', 'Rider delivery execution and GPS updates'],
  ['logistics:track', 'logistics', 'View authorized active delivery tracking'],
  ['pickup:manage', 'pickup-points', 'Manage pickup arrival and handover'],
  ['finance:read', 'finance', 'View CoA and financial reports'],
  ['finance:coa:manage', 'finance', 'Manage Chart of Accounts'],
  ['finance:periods:manage', 'finance', 'Create and close fiscal periods'],
  ['finance:journal:post', 'finance', 'Post and reverse double-entry journals'],
  ['hr:manage', 'hr', 'Manage employees, departments, leave, attendance'],
  ['hr:leave:request', 'hr', 'Submit leave requests'],
  ['hr:payroll:manage', 'hr', 'Configure payroll components and calculate runs'],
  ['hr:payroll:approve', 'hr', 'Approve payroll runs'],
  ['hr:payslips:self', 'hr', 'View own payslips'],
  ['notifications:send', 'notifications', 'Send notifications'],
  ['reporting:read', 'reporting', 'View operational reports'],
  ['reporting:finance:read', 'reporting', 'View AP/AR financial reports'],
  ['compliance:read', 'administration', 'View compliance licenses'],
  ['compliance:manage', 'administration', 'Manage compliance licenses'],
  ['compliance:recall', 'administration', 'Initiate regulatory product recalls'],
  ['admin:settings:read', 'administration', 'View system settings'],
  ['admin:settings:manage', 'administration', 'Update system settings'],
  ['outbox:replay', 'administration', 'Replay failed or dead-lettered outbox events'],
  ['audit:read', 'audit', 'Query immutable audit logs'],
];

const ROLE_DEFINITIONS: Record<string, { name: string; isSystem: boolean; permissions: string[] }> =
  {
    SUPERADMIN: {
      name: 'Super Administrator',
      isSystem: true,
      permissions: PERMISSIONS.map((p) => p[0]),
    },
    SYSTEM_ADMIN: {
      name: 'System Administrator',
      isSystem: true,
      permissions: PERMISSIONS.map((p) => p[0]),
    },
    CUSTOMER: {
      name: 'Customer / Patient',
      isSystem: true,
      permissions: [
        'customers:self',
        'prescriptions:upload',
        'prescriptions:read',
        'orders:create',
        'orders:read',
        'orders:allocate',
        'orders:decide',
        'orders:cancel',
        'orders:return',
        'payments:create',
        'logistics:track',
        'catalog:read',
      ],
    },
    PHARMACIST: {
      name: 'Licensed Pharmacist',
      isSystem: true,
      permissions: [
        'catalog:read',
        'catalog:substitutions:approve',
        'prescriptions:read',
        'prescriptions:review',
        'orders:read:all',
        'hr:payslips:self',
        'hr:leave:request',
      ],
    },
    WAREHOUSE_MANAGER: {
      name: 'Warehouse Manager',
      isSystem: true,
      permissions: [
        'locations:read',
        'catalog:read',
        'inventory:read',
        'inventory:manage',
        'inventory:receive',
        'inventory:reserve',
        'inventory:adjust:request',
        'inventory:adjust:approve',
        'inventory:transfer',
        'warehouse:manage',
        'warehouse:pick',
        'warehouse:count',
        'procurement:receive',
        'orders:read:all',
        'orders:allocate',
        'hr:payslips:self',
        'hr:leave:request',
      ],
    },
    WAREHOUSE_STAFF: {
      name: 'Warehouse Employee',
      isSystem: true,
      permissions: [
        'locations:read',
        'catalog:read',
        'inventory:read',
        'inventory:receive',
        'warehouse:pick',
        'warehouse:count',
        'hr:payslips:self',
        'hr:leave:request',
      ],
    },
    PROCUREMENT_OFFICER: {
      name: 'Procurement Officer',
      isSystem: true,
      permissions: [
        'catalog:read',
        'inventory:read',
        'procurement:read',
        'procurement:manage',
        'procurement:po:create',
        'procurement:po:approve',
        'procurement:receive',
        'hr:payslips:self',
        'hr:leave:request',
      ],
    },
    FINANCE_MANAGER: {
      name: 'Finance & Accounting Manager',
      isSystem: true,
      permissions: [
        'finance:read',
        'finance:coa:manage',
        'finance:periods:manage',
        'finance:journal:post',
        'payments:create',
        'payments:manage',
        'payments:capture',
        'payments:refund',
        'partners:settle',
        'partners:approve',
        'reporting:read',
        'reporting:finance:read',
        'audit:read',
        'hr:payslips:self',
        'hr:leave:request',
      ],
    },
    HR_MANAGER: {
      name: 'HR & Payroll Manager',
      isSystem: true,
      permissions: [
        'hr:manage',
        'hr:leave:request',
        'hr:payroll:manage',
        'hr:payroll:approve',
        'hr:payslips:self',
      ],
    },
    DISPATCHER: {
      name: 'Logistics Dispatcher',
      isSystem: true,
      permissions: [
        'logistics:dispatch',
        'logistics:track',
        'pickup:manage',
        'orders:read:all',
        'hr:payslips:self',
        'hr:leave:request',
      ],
    },
    RIDER: {
      name: 'Delivery Rider',
      isSystem: true,
      permissions: ['logistics:deliver', 'hr:payslips:self', 'hr:leave:request'],
    },
    PARTNER_MANAGER: {
      name: 'Partner Pharmacy Manager',
      isSystem: true,
      permissions: [
        'locations:read',
        'catalog:read',
        'pricing:read',
        'inventory:read',
        'inventory:receive',
        'warehouse:pick',
        'payments:capture',
        'partners:manage',
        'partners:settle',
        'hr:payslips:self',
        'hr:leave:request',
      ],
    },
    OPS_MANAGER: {
      name: 'Operations Manager',
      isSystem: true,
      permissions: [
        'organizations:read',
        'locations:read',
        'catalog:read',
        'pricing:read',
        'inventory:read',
        'orders:read:all',
        'orders:manage',
        'orders:allocate',
        'partners:manage',
        'partners:approve',
        'logistics:dispatch',
        'logistics:track',
        'reporting:read',
        'compliance:read',
        'audit:read',
        'hr:payslips:self',
        'hr:leave:request',
      ],
    },
  };

export async function seedDatabase(connectionString: string): Promise<void> {
  const client = new Client({
    connectionString,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  });
  await client.connect();

  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL app.bypass_rls = 'true'`);

    // 1. Seed Permissions
    for (const [code, module, description] of PERMISSIONS) {
      await client.query(
        `INSERT INTO permissions (code, module, description)
         VALUES ($1, $2, $3)
         ON CONFLICT (code) DO UPDATE SET module = EXCLUDED.module, description = EXCLUDED.description`,
        [code, module, description],
      );
    }

    // 2. Seed Roles & Role-Permissions
    for (const [code, def] of Object.entries(ROLE_DEFINITIONS)) {
      const roleRes = await client.query<{ id: string }>(
        `INSERT INTO roles (code, name, is_system_role)
         VALUES ($1, $2, $3)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [code, def.name, def.isSystem],
      );
      const roleId = roleRes.rows[0]!.id;
      await client.query(
        `INSERT INTO role_permissions (role_id, permission_id)
         SELECT $1, p.id FROM permissions p WHERE p.code = ANY($2::text[])
         ON CONFLICT DO NOTHING`,
        [roleId, def.permissions],
      );
    }

    // 3. Seed Company Organization & Initial Dhaka / Gazipur Regions & Locations
    const orgRes = await client.query<{ id: string }>(
      `INSERT INTO organizations (code, name, org_type, legal_name, country_code, default_currency)
       VALUES ('CAREGRID-BD', 'CareGrid Healthcare Bangladesh', 'COMPANY', 'CareGrid Healthcare Bangladesh Ltd.', 'BD', 'BDT')
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
    );
    const companyOrgId = orgRes.rows[0]!.id;

    const dhkRegionRes = await client.query<{ id: string }>(
      `INSERT INTO operational_regions (code, name, division, district)
       VALUES ('BD-DHK-CENTRAL', 'Dhaka Central Hospital Belt', 'Dhaka', 'Dhaka')
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
    );
    await client.query(
      `INSERT INTO operational_regions (code, name, division, district)
       VALUES ('BD-GAZ-MAIN', 'Gazipur Industrial & Medical Corridor', 'Dhaka', 'Gazipur')
       ON CONFLICT (code) DO NOTHING`,
    );

    const whRes = await client.query<{ id: string }>(
      `INSERT INTO locations (
         organization_id, region_id, code, name, location_type, address_line1, area, city, district,
         latitude, longitude, supports_cold_chain, supports_pickup
       ) VALUES ($1, $2, 'WH-DHK-01', 'Dhaka Central Medical Warehouse', 'WAREHOUSE',
                 '14 Bakshibazar Road, Near DMCH', 'Bakshibazar', 'Dhaka', 'Dhaka', 23.7259, 90.3976, TRUE, TRUE)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [companyOrgId, dhkRegionRes.rows[0]!.id],
    );

    await client.query(
      `INSERT INTO delivery_zones (
         region_id, warehouse_location_id, code, name, center_latitude, center_longitude,
         radius_km, base_delivery_fee, express_delivery_fee
       ) VALUES ($1, $2, 'ZONE-DHK-CORE', 'Dhaka Core Hospital Delivery Zone', 23.7259, 90.3976, 15.0, 40.00, 80.00)
       ON CONFLICT (code) DO NOTHING`,
      [dhkRegionRes.rows[0]!.id, whRes.rows[0]!.id],
    );

    // 4. Seed Default Retail Price List
    await client.query(
      `INSERT INTO price_lists (code, name, price_list_type, currency, is_default, is_active)
       VALUES ('BD-RETAIL-DEFAULT', 'CareGrid Bangladesh Standard Retail Price List', 'RETAIL_STANDARD', 'BDT', TRUE, TRUE)
       ON CONFLICT (code) DO NOTHING`,
    );

    // 5. Seed Standard Double-Entry Chart of Accounts & Open Fiscal Period
    const accounts: Array<[string, string, string, string]> = [
      ['1010', 'Cash & Mobile Banking Clearing', 'ASSET', 'DEBIT'],
      ['1100', 'Accounts Receivable', 'ASSET', 'DEBIT'],
      ['1300', 'Inventory - Company Owned', 'ASSET', 'DEBIT'],
      ['2010', 'Accounts Payable - Suppliers', 'LIABILITY', 'CREDIT'],
      ['2020', 'Accounts Payable - Partner Pharmacies', 'LIABILITY', 'CREDIT'],
      ['3010', 'Share Capital & Retained Earnings', 'EQUITY', 'CREDIT'],
      ['4010', 'Medicine Retail Sales Revenue', 'REVENUE', 'CREDIT'],
      ['4020', 'Partner Marketplace Commission Revenue', 'REVENUE', 'CREDIT'],
      ['5010', 'Cost of Medicines Sold', 'EXPENSE', 'DEBIT'],
      ['5020', 'Staff Payroll & Operations Expense', 'EXPENSE', 'DEBIT'],
    ];
    for (const [code, name, type, normal] of accounts) {
      await client.query(
        `INSERT INTO chart_of_accounts (account_code, account_name, account_type, normal_balance, is_system_account)
         VALUES ($1, $2, $3, $4, TRUE)
         ON CONFLICT (account_code) DO NOTHING`,
        [code, name, type, normal],
      );
    }

    await client.query(
      `INSERT INTO fiscal_periods (period_code, start_date, end_date, status)
       VALUES ('FY2026-Q4', '2026-01-01', '2027-12-31', 'OPEN')
       ON CONFLICT (period_code) DO NOTHING`,
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL must be set');
    process.exit(1);
  }
  seedDatabase(url)
    .then(() => console.log('CareGrid ERP database seeded successfully.'))
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
