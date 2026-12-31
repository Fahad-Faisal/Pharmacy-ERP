import {
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';
import {
  CurrentActor,
  isVerifiedSuperAdmin,
  ReqContext,
} from '../../common/context/request-context';
import type { ActorPrincipal, RequestContext } from '../../common/context/request-context';
import { RequirePermissions } from '../../common/decorators/auth.decorators';
import {
  ConflictError,
  ForbiddenScopeError,
  NotFoundError,
} from '../../common/errors/domain.errors';
import { Money, sumMoney } from '../../common/money/money';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { OutboxService } from '../../infrastructure/outbox/outbox.service';
import { AuditService } from '../audit/audit.service';

export class CreateDepartmentDto {
  @ApiProperty()
  @IsUUID()
  organizationId!: string;

  @ApiProperty()
  @IsString()
  code!: string;

  @ApiProperty()
  @IsString()
  name!: string;
}

export class UpdateDepartmentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  code?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateEmployeeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiProperty()
  @IsString()
  employeeCode!: string;

  @ApiProperty()
  @IsUUID()
  organizationId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiProperty()
  @IsString()
  fullName!: string;

  @ApiProperty()
  @IsDateString()
  hireDate!: string;

  @ApiProperty({ example: '35000.00' })
  @IsNumberString()
  baseSalary!: string;
}

export class UpdateEmployeeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  fullName?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  locationId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  departmentId?: string | null;

  @ApiPropertyOptional({
    enum: ['PROBATION', 'ACTIVE', 'ON_LEAVE', 'TERMINATED', 'RESIGNED'],
  })
  @IsOptional()
  @IsIn(['PROBATION', 'ACTIVE', 'ON_LEAVE', 'TERMINATED', 'RESIGNED'])
  employmentStatus?: 'PROBATION' | 'ACTIVE' | 'ON_LEAVE' | 'TERMINATED' | 'RESIGNED';

  @ApiPropertyOptional({ example: '40000.00' })
  @IsOptional()
  @IsNumberString()
  baseSalary?: string;
}

export class CreatePayrollComponentDto {
  @ApiProperty({ example: 'HOUSE_RENT_ALLOWANCE' })
  @IsString()
  code!: string;

  @ApiProperty({ example: 'House Rent Allowance' })
  @IsString()
  name!: string;

  @ApiProperty({ enum: ['EARNING', 'DEDUCTION'] })
  @IsIn(['EARNING', 'DEDUCTION'])
  componentType!: 'EARNING' | 'DEDUCTION';

  @ApiProperty({ enum: ['FIXED', 'PCT_OF_BASE'] })
  @IsIn(['FIXED', 'PCT_OF_BASE'])
  calculationMode!: 'FIXED' | 'PCT_OF_BASE';

  @ApiProperty({ example: '20.0000' })
  @IsNumberString()
  defaultValue!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isStatutoryConfigurable?: boolean;
}

export class UpdatePayrollComponentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ enum: ['EARNING', 'DEDUCTION'] })
  @IsOptional()
  @IsIn(['EARNING', 'DEDUCTION'])
  componentType?: 'EARNING' | 'DEDUCTION';

  @ApiPropertyOptional({ enum: ['FIXED', 'PCT_OF_BASE'] })
  @IsOptional()
  @IsIn(['FIXED', 'PCT_OF_BASE'])
  calculationMode?: 'FIXED' | 'PCT_OF_BASE';

  @ApiPropertyOptional({ example: '25.0000' })
  @IsOptional()
  @IsNumberString()
  defaultValue?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isStatutoryConfigurable?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateLeaveRequestDto {
  @ApiProperty()
  @IsUUID()
  employeeId!: string;

  @ApiProperty()
  @IsUUID()
  leaveTypeId!: string;

  @ApiProperty()
  @IsDateString()
  startDate!: string;

  @ApiProperty()
  @IsDateString()
  endDate!: string;

  @ApiProperty()
  @IsNumberString()
  daysCount!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}

export class LeaveDecisionReasonDto {
  @ApiPropertyOptional({ example: 'Insufficient shift coverage' })
  @IsOptional()
  @IsString()
  reason?: string;
}

export class RecordAttendanceDto {
  @ApiProperty()
  @IsUUID()
  employeeId!: string;

  @ApiProperty()
  @IsDateString()
  attendanceDate!: string;

  @ApiProperty({ enum: ['PRESENT', 'LATE', 'ABSENT', 'HALF_DAY', 'ON_LEAVE'] })
  @IsIn(['PRESENT', 'LATE', 'ABSENT', 'HALF_DAY', 'ON_LEAVE'])
  status!: string;
}

export class AttendanceCheckoutDto {
  @ApiPropertyOptional({ example: '2026-12-26T17:30:00Z' })
  @IsOptional()
  @IsDateString()
  checkOutAt?: string;
}

export class RunPayrollDto {
  @ApiProperty()
  @IsUUID()
  organizationId!: string;

  @ApiProperty()
  @IsDateString()
  periodStart!: string;

  @ApiProperty()
  @IsDateString()
  periodEnd!: string;
}

export class CreateLeaveTypeDto {
  @ApiProperty({ example: 'ANNUAL' })
  @IsString()
  code!: string;

  @ApiProperty({ example: 'Annual Leave' })
  @IsString()
  name!: string;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  annualAllowanceDays!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPaid?: boolean;
}

export class UpdateLeaveTypeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  annualAllowanceDays?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPaid?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreatePositionDto {
  @ApiProperty()
  @IsUUID()
  departmentId!: string;

  @ApiProperty({ example: 'SR_PHARMACIST' })
  @IsString()
  code!: string;

  @ApiProperty({ example: 'Senior Pharmacist' })
  @IsString()
  title!: string;

  @ApiPropertyOptional({ example: '40000.00' })
  @IsOptional()
  @IsNumberString()
  baseSalaryMin?: string;

  @ApiPropertyOptional({ example: '65000.00' })
  @IsOptional()
  @IsNumberString()
  baseSalaryMax?: string;
}

export class UpdatePositionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumberString()
  baseSalaryMin?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumberString()
  baseSalaryMax?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateShiftDto {
  @ApiProperty()
  @IsUUID()
  locationId!: string;

  @ApiProperty({ example: 'Morning Shift' })
  @IsString()
  name!: string;

  @ApiProperty({ example: '08:00:00' })
  @IsString()
  startTime!: string;

  @ApiProperty({ example: '16:00:00' })
  @IsString()
  endTime!: string;
}

export class UpdateShiftDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  startTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  endTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateRosterDto {
  @ApiProperty()
  @IsUUID()
  employeeId!: string;

  @ApiProperty()
  @IsUUID()
  shiftId!: string;

  @ApiProperty({ example: '2026-12-27' })
  @IsDateString()
  rosterDate!: string;
}

export class UpdateRosterDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  shiftId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  rosterDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

function getScopedOrganizationIds(actor: Pick<ActorPrincipal, 'scopes'>): string[] {
  return Array.from(
    new Set(actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v))),
  );
}

function assertHrOrganizationScope(
  actor: Pick<ActorPrincipal, 'roles' | 'scopes'>,
  organizationId: string,
): void {
  if (isVerifiedSuperAdmin(actor)) return;
  const orgIds = getScopedOrganizationIds(actor);
  if (!orgIds.includes(organizationId)) {
    throw new ForbiddenScopeError('Actor does not have HR scope for this organization');
  }
}

@Injectable()
export class HrService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly outbox?: OutboxService,
  ) {}

  async listDepartments(actor: Pick<ActorPrincipal, 'roles' | 'scopes'>) {
    if (isVerifiedSuperAdmin(actor)) {
      const res = await this.db.query(
        `SELECT id, organization_id, code, name, is_active, created_at
         FROM hr_departments
         ORDER BY name ASC
         LIMIT 200`,
      );
      return res.rows;
    }

    const orgIds = getScopedOrganizationIds(actor);
    if (orgIds.length === 0) return [];

    const res = await this.db.query(
      `SELECT id, organization_id, code, name, is_active, created_at
       FROM hr_departments
       WHERE organization_id = ANY($1::uuid[])
       ORDER BY name ASC
       LIMIT 200`,
      [orgIds],
    );
    return res.rows;
  }

  async createDepartment(dto: CreateDepartmentDto) {
    const res = await this.db.query(
      `INSERT INTO hr_departments (organization_id, code, name) VALUES ($1, $2, $3) RETURNING *`,
      [dto.organizationId, dto.code, dto.name],
    );
    return res.rows[0];
  }

  async updateDepartment(ctx: RequestContext, departmentId: string, dto: UpdateDepartmentDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        code: string;
        name: string;
        is_active: boolean;
      }>(`SELECT * FROM hr_departments WHERE id = $1 FOR UPDATE`, [departmentId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrDepartment', departmentId);
      }
      const existing = existingRes.rows[0]!;
      assertHrOrganizationScope(ctx.actor, existing.organization_id);

      const updated = await client.query(
        `UPDATE hr_departments
         SET code = $2,
             name = $3,
             is_active = $4
         WHERE id = $1
         RETURNING *`,
        [
          departmentId,
          dto.code ?? existing.code,
          dto.name ?? existing.name,
          dto.isActive !== undefined ? dto.isActive : existing.is_active,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'HR_DEPARTMENT_UPDATED',
          resourceType: 'hr_department',
          resourceId: departmentId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
          beforeState: existing,
          afterState: updated.rows[0],
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async deactivateDepartment(ctx: RequestContext, departmentId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        code: string;
        name: string;
        is_active: boolean;
      }>(`SELECT * FROM hr_departments WHERE id = $1 FOR UPDATE`, [departmentId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrDepartment', departmentId);
      }
      const existing = existingRes.rows[0]!;
      assertHrOrganizationScope(ctx.actor, existing.organization_id);

      const activeEmpRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt
         FROM hr_employees
         WHERE department_id = $1 AND employment_status NOT IN ('TERMINATED', 'RESIGNED')`,
        [departmentId],
      );
      if ((activeEmpRes.rows[0]?.cnt ?? 0) > 0) {
        throw new ConflictError(
          'Cannot deactivate department with active employees assigned',
        );
      }

      const updated = await client.query(
        `UPDATE hr_departments SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [departmentId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'HR_DEPARTMENT_DEACTIVATED',
          resourceType: 'hr_department',
          resourceId: departmentId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
          beforeState: existing,
          afterState: updated.rows[0],
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async createEmployee(ctx: RequestContext, dto: CreateEmployeeDto) {
    const res = await this.db.query(
      `INSERT INTO hr_employees (
         user_id, employee_code, organization_id, location_id, department_id,
         full_name, hire_date, base_salary
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8) RETURNING *`,
      [
        dto.userId ?? null,
        dto.employeeCode,
        dto.organizationId,
        dto.locationId ?? null,
        dto.departmentId ?? null,
        dto.fullName,
        dto.hireDate,
        Money.of(dto.baseSalary).toFixed2(),
      ],
    );
    await this.audit.record({
      actor: ctx.actor,
      action: 'EMPLOYEE_CREATED',
      resourceType: 'hr_employee',
      resourceId: res.rows[0]!.id as string,
      organizationId: dto.organizationId,
      correlationId: ctx.correlationId,
    });
    return res.rows[0];
  }

  async updateEmployee(ctx: RequestContext, employeeId: string, dto: UpdateEmployeeDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        location_id: string | null;
        department_id: string | null;
        full_name: string;
        employment_status: string;
        base_salary: string;
      }>(`SELECT * FROM hr_employees WHERE id = $1 FOR UPDATE`, [employeeId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrEmployee', employeeId);
      }
      const existing = existingRes.rows[0]!;
      assertHrOrganizationScope(ctx.actor, existing.organization_id);

      const nextSalary =
        dto.baseSalary !== undefined
          ? Money.of(dto.baseSalary).toFixed2()
          : Money.of(existing.base_salary).toFixed2();

      const updated = await client.query(
        `UPDATE hr_employees
         SET full_name = $2,
             location_id = $3,
             department_id = $4,
             employment_status = $5,
             base_salary = $6,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          employeeId,
          dto.fullName ?? existing.full_name,
          dto.locationId !== undefined ? dto.locationId : existing.location_id,
          dto.departmentId !== undefined ? dto.departmentId : existing.department_id,
          dto.employmentStatus ?? existing.employment_status,
          nextSalary,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'EMPLOYEE_UPDATED',
          resourceType: 'hr_employee',
          resourceId: employeeId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
          beforeState: existing,
          afterState: updated.rows[0],
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async deactivateEmployee(ctx: RequestContext, employeeId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        full_name: string;
        employment_status: string;
      }>(`SELECT * FROM hr_employees WHERE id = $1 FOR UPDATE`, [employeeId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrEmployee', employeeId);
      }
      const existing = existingRes.rows[0]!;
      assertHrOrganizationScope(ctx.actor, existing.organization_id);

      const updated = await client.query(
        `UPDATE hr_employees
         SET employment_status = 'TERMINATED', updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [employeeId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'EMPLOYEE_DEACTIVATED',
          resourceType: 'hr_employee',
          resourceId: employeeId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
          beforeState: existing,
          afterState: updated.rows[0],
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async listPayrollComponents() {
    const res = await this.db.query(
      `SELECT id, code, name, component_type, calculation_mode,
              default_value::text, is_statutory_configurable, is_active
       FROM hr_payroll_components
       ORDER BY component_type ASC, code ASC
       LIMIT 200`,
    );
    return res.rows;
  }

  async createPayrollComponent(dto: CreatePayrollComponentDto) {
    const res = await this.db.query(
      `INSERT INTO hr_payroll_components (
         code, name, component_type, calculation_mode, default_value, is_statutory_configurable
       ) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [
        dto.code,
        dto.name,
        dto.componentType,
        dto.calculationMode,
        Money.of(dto.defaultValue).toFixed4(),
        dto.isStatutoryConfigurable ?? false,
      ],
    );
    return res.rows[0];
  }

  async updatePayrollComponent(
    ctx: RequestContext,
    componentId: string,
    dto: UpdatePayrollComponentDto,
  ) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        code: string;
        name: string;
        component_type: string;
        calculation_mode: string;
        default_value: string;
        is_statutory_configurable: boolean;
        is_active: boolean;
      }>(`SELECT * FROM hr_payroll_components WHERE id = $1 FOR UPDATE`, [componentId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrPayrollComponent', componentId);
      }
      const existing = existingRes.rows[0]!;

      const nextDefaultValue =
        dto.defaultValue !== undefined
          ? Money.of(dto.defaultValue).toFixed4()
          : Money.of(existing.default_value).toFixed4();

      const updated = await client.query(
        `UPDATE hr_payroll_components
         SET name = $2,
             component_type = $3,
             calculation_mode = $4,
             default_value = $5,
             is_statutory_configurable = $6,
             is_active = $7
         WHERE id = $1
         RETURNING *`,
        [
          componentId,
          dto.name ?? existing.name,
          dto.componentType ?? existing.component_type,
          dto.calculationMode ?? existing.calculation_mode,
          nextDefaultValue,
          dto.isStatutoryConfigurable !== undefined
            ? dto.isStatutoryConfigurable
            : existing.is_statutory_configurable,
          dto.isActive !== undefined ? dto.isActive : existing.is_active,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'HR_PAYROLL_COMPONENT_UPDATED',
          resourceType: 'hr_payroll_component',
          resourceId: componentId,
          correlationId: ctx.correlationId,
          beforeState: existing,
          afterState: updated.rows[0],
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async deactivatePayrollComponent(ctx: RequestContext, componentId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        code: string;
        name: string;
        is_active: boolean;
      }>(`SELECT * FROM hr_payroll_components WHERE id = $1 FOR UPDATE`, [componentId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrPayrollComponent', componentId);
      }
      const existing = existingRes.rows[0]!;

      const updated = await client.query(
        `UPDATE hr_payroll_components SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [componentId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'HR_PAYROLL_COMPONENT_DEACTIVATED',
          resourceType: 'hr_payroll_component',
          resourceId: componentId,
          correlationId: ctx.correlationId,
          beforeState: existing,
          afterState: updated.rows[0],
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async listLeaveTypes() {
    const res = await this.db.query(
      `SELECT id, code, name, annual_allowance_days, is_paid, is_active
       FROM hr_leave_types
       ORDER BY code ASC
       LIMIT 200`,
    );
    return res.rows;
  }

  async createLeaveType(dto: CreateLeaveTypeDto) {
    const res = await this.db.query(
      `INSERT INTO hr_leave_types (code, name, annual_allowance_days, is_paid)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [dto.code, dto.name, dto.annualAllowanceDays, dto.isPaid ?? true],
    );
    return res.rows[0];
  }

  async updateLeaveType(ctx: RequestContext, leaveTypeId: string, dto: UpdateLeaveTypeDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        code: string;
        name: string;
        annual_allowance_days: number;
        is_paid: boolean;
        is_active: boolean;
      }>(`SELECT * FROM hr_leave_types WHERE id = $1 FOR UPDATE`, [leaveTypeId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrLeaveType', leaveTypeId);
      }
      const existing = existingRes.rows[0]!;

      const updated = await client.query(
        `UPDATE hr_leave_types
         SET name = $2,
             annual_allowance_days = $3,
             is_paid = $4,
             is_active = $5
         WHERE id = $1
         RETURNING *`,
        [
          leaveTypeId,
          dto.name ?? existing.name,
          dto.annualAllowanceDays !== undefined
            ? dto.annualAllowanceDays
            : existing.annual_allowance_days,
          dto.isPaid !== undefined ? dto.isPaid : existing.is_paid,
          dto.isActive !== undefined ? dto.isActive : existing.is_active,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'HR_LEAVE_TYPE_UPDATED',
          resourceType: 'hr_leave_type',
          resourceId: leaveTypeId,
          correlationId: ctx.correlationId,
          beforeState: existing,
          afterState: updated.rows[0],
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async deactivateLeaveType(ctx: RequestContext, leaveTypeId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        code: string;
        name: string;
        is_active: boolean;
      }>(`SELECT * FROM hr_leave_types WHERE id = $1 FOR UPDATE`, [leaveTypeId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrLeaveType', leaveTypeId);
      }
      const existing = existingRes.rows[0]!;

      const pendingRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt
         FROM hr_leave_requests
         WHERE leave_type_id = $1 AND status = 'PENDING'`,
        [leaveTypeId],
      );
      if ((pendingRes.rows[0]?.cnt ?? 0) > 0) {
        throw new ConflictError(
          'Cannot deactivate leave type with pending leave requests',
        );
      }

      const updated = await client.query(
        `UPDATE hr_leave_types SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [leaveTypeId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'HR_LEAVE_TYPE_DEACTIVATED',
          resourceType: 'hr_leave_type',
          resourceId: leaveTypeId,
          correlationId: ctx.correlationId,
          beforeState: existing,
          afterState: updated.rows[0],
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async requestLeave(ctx: RequestContext, dto: CreateLeaveRequestDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const empRes = await client.query<{
        id: string;
        user_id: string | null;
        organization_id: string;
      }>(`SELECT id, user_id, organization_id FROM hr_employees WHERE id = $1`, [dto.employeeId]);
      if (empRes.rows.length === 0) {
        throw new NotFoundError('HrEmployee', dto.employeeId);
      }
      const emp = empRes.rows[0]!;
      const canManageAll = isVerifiedSuperAdmin(ctx.actor) || ctx.actor.permissions.has('hr:manage');
      if (!canManageAll && emp.user_id !== ctx.actor.userId) {
        throw new ForbiddenScopeError('Employees may only submit leave requests for themselves');
      }
      if (canManageAll && !isVerifiedSuperAdmin(ctx.actor)) {
        assertHrOrganizationScope(ctx.actor, emp.organization_id);
      }

      const res = await client.query<{ id: string }>(
        `INSERT INTO hr_leave_requests (employee_id, leave_type_id, start_date, end_date, days_count, reason)
         VALUES ($1, $2, $3::date, $4::date, $5, $6) RETURNING *`,
        [
          dto.employeeId,
          dto.leaveTypeId,
          dto.startDate,
          dto.endDate,
          dto.daysCount,
          dto.reason ?? null,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'LEAVE_REQUEST_CREATED',
          resourceType: 'hr_leave_request',
          resourceId: res.rows[0]!.id,
          organizationId: emp.organization_id,
          correlationId: ctx.correlationId,
        },
        client,
      );

      return res.rows[0];
    });
  }

  async approveLeave(ctx: RequestContext, leaveId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const checkRes = await client.query<{ id: string; organization_id: string; status: string }>(
        `SELECT lr.id, e.organization_id, lr.status
         FROM hr_leave_requests lr
         JOIN hr_employees e ON e.id = lr.employee_id
         WHERE lr.id = $1 FOR UPDATE`,
        [leaveId],
      );
      if (checkRes.rows.length === 0) {
        throw new NotFoundError('HrLeaveRequest', leaveId);
      }
      assertHrOrganizationScope(ctx.actor, checkRes.rows[0]!.organization_id);
      if (checkRes.rows[0]!.status !== 'PENDING') {
        throw new ConflictError('Leave request is not in PENDING status');
      }

      const res = await client.query(
        `UPDATE hr_leave_requests SET status = 'APPROVED', approved_by = $2, approved_at = NOW()
         WHERE id = $1 RETURNING *`,
        [leaveId, ctx.actor.userId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'LEAVE_REQUEST_APPROVED',
          resourceType: 'hr_leave_request',
          resourceId: leaveId,
          organizationId: checkRes.rows[0]!.organization_id,
          correlationId: ctx.correlationId,
        },
        client,
      );
      return res.rows[0];
    });
  }

  async rejectLeave(ctx: RequestContext, leaveId: string, dto: LeaveDecisionReasonDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const checkRes = await client.query<{
        id: string;
        organization_id: string;
        status: string;
        reason: string | null;
      }>(
        `SELECT lr.id, e.organization_id, lr.status, lr.reason
         FROM hr_leave_requests lr
         JOIN hr_employees e ON e.id = lr.employee_id
         WHERE lr.id = $1 FOR UPDATE`,
        [leaveId],
      );
      if (checkRes.rows.length === 0) {
        throw new NotFoundError('HrLeaveRequest', leaveId);
      }
      const existing = checkRes.rows[0]!;
      assertHrOrganizationScope(ctx.actor, existing.organization_id);
      if (existing.status !== 'PENDING') {
        throw new ConflictError('Only PENDING leave requests can be rejected');
      }

      const nextReason = dto.reason
        ? `${existing.reason ? `${existing.reason} | ` : ''}Rejected: ${dto.reason}`
        : existing.reason;

      const res = await client.query(
        `UPDATE hr_leave_requests
         SET status = 'REJECTED', approved_by = $2, approved_at = NOW(), reason = $3
         WHERE id = $1 RETURNING *`,
        [leaveId, ctx.actor.userId, nextReason],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'LEAVE_REQUEST_REJECTED',
          resourceType: 'hr_leave_request',
          resourceId: leaveId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
          afterState: { status: 'REJECTED', reason: dto.reason ?? null },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async cancelLeave(ctx: RequestContext, leaveId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const checkRes = await client.query<{
        id: string;
        user_id: string | null;
        organization_id: string;
        status: string;
      }>(
        `SELECT lr.id, e.user_id, e.organization_id, lr.status
         FROM hr_leave_requests lr
         JOIN hr_employees e ON e.id = lr.employee_id
         WHERE lr.id = $1 FOR UPDATE`,
        [leaveId],
      );
      if (checkRes.rows.length === 0) {
        throw new NotFoundError('HrLeaveRequest', leaveId);
      }
      const existing = checkRes.rows[0]!;
      const canManage = isVerifiedSuperAdmin(ctx.actor) || ctx.actor.permissions.has('hr:manage');
      if (!canManage && existing.user_id !== ctx.actor.userId) {
        throw new ForbiddenScopeError('Cannot cancel another employee leave request');
      }
      if (existing.status !== 'PENDING') {
        throw new ConflictError('Only PENDING leave requests can be cancelled');
      }

      const res = await client.query(
        `UPDATE hr_leave_requests SET status = 'CANCELLED' WHERE id = $1 RETURNING *`,
        [leaveId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'LEAVE_REQUEST_CANCELLED',
          resourceType: 'hr_leave_request',
          resourceId: leaveId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
        },
        client,
      );
      return res.rows[0];
    });
  }

  async listAttendance(actor: Pick<ActorPrincipal, 'roles' | 'scopes'>) {
    if (isVerifiedSuperAdmin(actor)) {
      const res = await this.db.query(
        `SELECT a.id, a.employee_id, e.employee_code, e.full_name AS employee_name,
                e.organization_id, a.attendance_date, a.check_in_at, a.check_out_at,
                a.status, a.correction_reason
         FROM hr_attendance_logs a
         JOIN hr_employees e ON e.id = a.employee_id
         ORDER BY a.attendance_date DESC, a.check_in_at DESC
         LIMIT 200`,
      );
      return res.rows;
    }

    const orgIds = getScopedOrganizationIds(actor);
    if (orgIds.length === 0) return [];

    const res = await this.db.query(
      `SELECT a.id, a.employee_id, e.employee_code, e.full_name AS employee_name,
              e.organization_id, a.attendance_date, a.check_in_at, a.check_out_at,
              a.status, a.correction_reason
       FROM hr_attendance_logs a
       JOIN hr_employees e ON e.id = a.employee_id
       WHERE e.organization_id = ANY($1::uuid[])
       ORDER BY a.attendance_date DESC, a.check_in_at DESC
       LIMIT 200`,
      [orgIds],
    );
    return res.rows;
  }

  async recordAttendance(dto: RecordAttendanceDto) {
    const res = await this.db.query(
      `INSERT INTO hr_attendance_logs (employee_id, attendance_date, check_in_at, status)
       VALUES ($1, $2::date, NOW(), $3)
       ON CONFLICT (employee_id, attendance_date) DO UPDATE SET status = EXCLUDED.status
       RETURNING *`,
      [dto.employeeId, dto.attendanceDate, dto.status],
    );
    return res.rows[0];
  }

  async checkoutAttendance(ctx: RequestContext, attendanceId: string, dto: AttendanceCheckoutDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        check_out_at: string | null;
      }>(
        `SELECT a.id, e.organization_id, a.check_out_at
         FROM hr_attendance_logs a
         JOIN hr_employees e ON e.id = a.employee_id
         WHERE a.id = $1 FOR UPDATE`,
        [attendanceId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrAttendanceLog', attendanceId);
      }
      assertHrOrganizationScope(ctx.actor, existingRes.rows[0]!.organization_id);

      const updated = await client.query(
        `UPDATE hr_attendance_logs
         SET check_out_at = COALESCE($2::timestamptz, NOW())
         WHERE id = $1
         RETURNING *`,
        [attendanceId, dto.checkOutAt ?? null],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'ATTENDANCE_CHECKOUT_RECORDED',
          resourceType: 'hr_attendance_log',
          resourceId: attendanceId,
          organizationId: existingRes.rows[0]!.organization_id,
          correlationId: ctx.correlationId,
        },
        client,
      );

      return updated.rows[0];
    });
  }

  // --- Positions CRUD ---
  async listPositions(actor: Pick<ActorPrincipal, 'roles' | 'scopes'>) {
    if (isVerifiedSuperAdmin(actor)) {
      const res = await this.db.query(
        `SELECT p.id, p.department_id, d.name AS department_name, d.organization_id,
                p.code, p.title, p.base_salary_min::text, p.base_salary_max::text, p.is_active
         FROM hr_positions p
         JOIN hr_departments d ON d.id = p.department_id
         ORDER BY p.title ASC
         LIMIT 200`,
      );
      return res.rows;
    }

    const orgIds = getScopedOrganizationIds(actor);
    if (orgIds.length === 0) return [];

    const res = await this.db.query(
      `SELECT p.id, p.department_id, d.name AS department_name, d.organization_id,
              p.code, p.title, p.base_salary_min::text, p.base_salary_max::text, p.is_active
       FROM hr_positions p
       JOIN hr_departments d ON d.id = p.department_id
       WHERE d.organization_id = ANY($1::uuid[])
       ORDER BY p.title ASC
       LIMIT 200`,
      [orgIds],
    );
    return res.rows;
  }

  async createPosition(ctx: RequestContext, dto: CreatePositionDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const deptRes = await client.query<{ organization_id: string }>(
        `SELECT organization_id FROM hr_departments WHERE id = $1`,
        [dto.departmentId],
      );
      if (deptRes.rows.length === 0) {
        throw new NotFoundError('HrDepartment', dto.departmentId);
      }
      assertHrOrganizationScope(ctx.actor, deptRes.rows[0]!.organization_id);

      const res = await client.query<{ id: string }>(
        `INSERT INTO hr_positions (department_id, code, title, base_salary_min, base_salary_max)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [
          dto.departmentId,
          dto.code,
          dto.title,
          dto.baseSalaryMin ? Money.of(dto.baseSalaryMin).toFixed2() : '0.00',
          dto.baseSalaryMax ? Money.of(dto.baseSalaryMax).toFixed2() : '0.00',
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'HR_POSITION_CREATED',
          resourceType: 'hr_position',
          resourceId: res.rows[0]!.id,
          organizationId: deptRes.rows[0]!.organization_id,
          correlationId: ctx.correlationId,
        },
        client,
      );
      return res.rows[0];
    });
  }

  async updatePosition(ctx: RequestContext, positionId: string, dto: UpdatePositionDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        title: string;
        base_salary_min: string;
        base_salary_max: string;
        is_active: boolean;
      }>(
        `SELECT p.id, d.organization_id, p.title, p.base_salary_min::text, p.base_salary_max::text, p.is_active
         FROM hr_positions p
         JOIN hr_departments d ON d.id = p.department_id
         WHERE p.id = $1 FOR UPDATE`,
        [positionId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrPosition', positionId);
      }
      const existing = existingRes.rows[0]!;
      assertHrOrganizationScope(ctx.actor, existing.organization_id);

      const updated = await client.query(
        `UPDATE hr_positions
         SET title = $2,
             base_salary_min = $3,
             base_salary_max = $4,
             is_active = $5
         WHERE id = $1
         RETURNING *`,
        [
          positionId,
          dto.title ?? existing.title,
          dto.baseSalaryMin !== undefined
            ? Money.of(dto.baseSalaryMin).toFixed2()
            : Money.of(existing.base_salary_min || '0').toFixed2(),
          dto.baseSalaryMax !== undefined
            ? Money.of(dto.baseSalaryMax).toFixed2()
            : Money.of(existing.base_salary_max || '0').toFixed2(),
          dto.isActive !== undefined ? dto.isActive : existing.is_active,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'HR_POSITION_UPDATED',
          resourceType: 'hr_position',
          resourceId: positionId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
        },
        client,
      );
      return updated.rows[0];
    });
  }

  async deactivatePosition(ctx: RequestContext, positionId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{ id: string; organization_id: string }>(
        `SELECT p.id, d.organization_id
         FROM hr_positions p
         JOIN hr_departments d ON d.id = p.department_id
         WHERE p.id = $1 FOR UPDATE`,
        [positionId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrPosition', positionId);
      }
      assertHrOrganizationScope(ctx.actor, existingRes.rows[0]!.organization_id);

      const activeRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM hr_employees
         WHERE position_id = $1 AND employment_status NOT IN ('TERMINATED', 'RESIGNED')`,
        [positionId],
      );
      if ((activeRes.rows[0]?.cnt ?? 0) > 0) {
        throw new ConflictError('Cannot deactivate position assigned to active employees');
      }

      const updated = await client.query(
        `UPDATE hr_positions SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [positionId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'HR_POSITION_DEACTIVATED',
          resourceType: 'hr_position',
          resourceId: positionId,
          organizationId: existingRes.rows[0]!.organization_id,
          correlationId: ctx.correlationId,
        },
        client,
      );
      return updated.rows[0];
    });
  }

  // --- Shifts CRUD ---
  async listShifts(actor: Pick<ActorPrincipal, 'roles' | 'scopes'>) {
    if (isVerifiedSuperAdmin(actor)) {
      const res = await this.db.query(
        `SELECT s.id, s.location_id, l.name AS location_name, l.organization_id,
                s.name, s.start_time::text, s.end_time::text, s.is_active
         FROM hr_shifts s
         JOIN locations l ON l.id = s.location_id
         ORDER BY s.name ASC
         LIMIT 200`,
      );
      return res.rows;
    }

    const orgIds = getScopedOrganizationIds(actor);
    if (orgIds.length === 0) return [];

    const res = await this.db.query(
      `SELECT s.id, s.location_id, l.name AS location_name, l.organization_id,
              s.name, s.start_time::text, s.end_time::text, s.is_active
       FROM hr_shifts s
       JOIN locations l ON l.id = s.location_id
       WHERE l.organization_id = ANY($1::uuid[])
       ORDER BY s.name ASC
       LIMIT 200`,
      [orgIds],
    );
    return res.rows;
  }

  async createShift(ctx: RequestContext, dto: CreateShiftDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const locRes = await client.query<{ organization_id: string }>(
        `SELECT organization_id FROM locations WHERE id = $1`,
        [dto.locationId],
      );
      if (locRes.rows.length === 0) {
        throw new NotFoundError('Location', dto.locationId);
      }
      assertHrOrganizationScope(ctx.actor, locRes.rows[0]!.organization_id);

      const res = await client.query<{ id: string }>(
        `INSERT INTO hr_shifts (location_id, name, start_time, end_time)
         VALUES ($1, $2, $3::time, $4::time) RETURNING *`,
        [dto.locationId, dto.name, dto.startTime, dto.endTime],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'HR_SHIFT_CREATED',
          resourceType: 'hr_shift',
          resourceId: res.rows[0]!.id,
          organizationId: locRes.rows[0]!.organization_id,
          correlationId: ctx.correlationId,
        },
        client,
      );
      return res.rows[0];
    });
  }

  async updateShift(ctx: RequestContext, shiftId: string, dto: UpdateShiftDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        name: string;
        start_time: string;
        end_time: string;
        is_active: boolean;
      }>(
        `SELECT s.id, l.organization_id, s.name, s.start_time::text, s.end_time::text, s.is_active
         FROM hr_shifts s
         JOIN locations l ON l.id = s.location_id
         WHERE s.id = $1 FOR UPDATE`,
        [shiftId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrShift', shiftId);
      }
      const existing = existingRes.rows[0]!;
      assertHrOrganizationScope(ctx.actor, existing.organization_id);

      const updated = await client.query(
        `UPDATE hr_shifts
         SET name = $2, start_time = $3::time, end_time = $4::time, is_active = $5
         WHERE id = $1 RETURNING *`,
        [
          shiftId,
          dto.name ?? existing.name,
          dto.startTime ?? existing.start_time,
          dto.endTime ?? existing.end_time,
          dto.isActive !== undefined ? dto.isActive : existing.is_active,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'HR_SHIFT_UPDATED',
          resourceType: 'hr_shift',
          resourceId: shiftId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
        },
        client,
      );
      return updated.rows[0];
    });
  }

  async deactivateShift(ctx: RequestContext, shiftId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{ id: string; organization_id: string }>(
        `SELECT s.id, l.organization_id
         FROM hr_shifts s
         JOIN locations l ON l.id = s.location_id
         WHERE s.id = $1 FOR UPDATE`,
        [shiftId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrShift', shiftId);
      }
      assertHrOrganizationScope(ctx.actor, existingRes.rows[0]!.organization_id);

      const updated = await client.query(
        `UPDATE hr_shifts SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [shiftId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'HR_SHIFT_DEACTIVATED',
          resourceType: 'hr_shift',
          resourceId: shiftId,
          organizationId: existingRes.rows[0]!.organization_id,
          correlationId: ctx.correlationId,
        },
        client,
      );
      return updated.rows[0];
    });
  }

  // --- Rosters CRUD ---
  async listRosters(actor: Pick<ActorPrincipal, 'roles' | 'scopes'>) {
    if (isVerifiedSuperAdmin(actor)) {
      const res = await this.db.query(
        `SELECT r.id, r.employee_id, e.full_name AS employee_name, e.organization_id,
                r.shift_id, s.name AS shift_name, r.roster_date, r.is_active
         FROM hr_rosters r
         JOIN hr_employees e ON e.id = r.employee_id
         JOIN hr_shifts s ON s.id = r.shift_id
         ORDER BY r.roster_date DESC
         LIMIT 200`,
      );
      return res.rows;
    }

    const orgIds = getScopedOrganizationIds(actor);
    if (orgIds.length === 0) return [];

    const res = await this.db.query(
      `SELECT r.id, r.employee_id, e.full_name AS employee_name, e.organization_id,
              r.shift_id, s.name AS shift_name, r.roster_date, r.is_active
       FROM hr_rosters r
       JOIN hr_employees e ON e.id = r.employee_id
       JOIN hr_shifts s ON s.id = r.shift_id
       WHERE e.organization_id = ANY($1::uuid[])
       ORDER BY r.roster_date DESC
       LIMIT 200`,
      [orgIds],
    );
    return res.rows;
  }

  async createRoster(ctx: RequestContext, dto: CreateRosterDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const empRes = await client.query<{ organization_id: string }>(
        `SELECT organization_id FROM hr_employees WHERE id = $1`,
        [dto.employeeId],
      );
      if (empRes.rows.length === 0) {
        throw new NotFoundError('HrEmployee', dto.employeeId);
      }
      assertHrOrganizationScope(ctx.actor, empRes.rows[0]!.organization_id);

      const res = await client.query<{ id: string }>(
        `INSERT INTO hr_rosters (employee_id, shift_id, roster_date)
         VALUES ($1, $2, $3::date) RETURNING *`,
        [dto.employeeId, dto.shiftId, dto.rosterDate],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'HR_ROSTER_CREATED',
          resourceType: 'hr_roster',
          resourceId: res.rows[0]!.id,
          organizationId: empRes.rows[0]!.organization_id,
          correlationId: ctx.correlationId,
        },
        client,
      );
      return res.rows[0];
    });
  }

  async updateRoster(ctx: RequestContext, rosterId: string, dto: UpdateRosterDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        shift_id: string;
        roster_date: string;
        is_active: boolean;
      }>(
        `SELECT r.id, e.organization_id, r.shift_id, r.roster_date::text, r.is_active
         FROM hr_rosters r
         JOIN hr_employees e ON e.id = r.employee_id
         WHERE r.id = $1 FOR UPDATE`,
        [rosterId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrRoster', rosterId);
      }
      const existing = existingRes.rows[0]!;
      assertHrOrganizationScope(ctx.actor, existing.organization_id);

      const updated = await client.query(
        `UPDATE hr_rosters
         SET shift_id = $2, roster_date = $3::date, is_active = $4
         WHERE id = $1 RETURNING *`,
        [
          rosterId,
          dto.shiftId ?? existing.shift_id,
          dto.rosterDate ?? existing.roster_date,
          dto.isActive !== undefined ? dto.isActive : existing.is_active,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'HR_ROSTER_UPDATED',
          resourceType: 'hr_roster',
          resourceId: rosterId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
        },
        client,
      );
      return updated.rows[0];
    });
  }

  async deactivateRoster(ctx: RequestContext, rosterId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{ id: string; organization_id: string }>(
        `SELECT r.id, e.organization_id
         FROM hr_rosters r
         JOIN hr_employees e ON e.id = r.employee_id
         WHERE r.id = $1 FOR UPDATE`,
        [rosterId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrRoster', rosterId);
      }
      assertHrOrganizationScope(ctx.actor, existingRes.rows[0]!.organization_id);

      const updated = await client.query(
        `UPDATE hr_rosters SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [rosterId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'HR_ROSTER_DEACTIVATED',
          resourceType: 'hr_roster',
          resourceId: rosterId,
          organizationId: existingRes.rows[0]!.organization_id,
          correlationId: ctx.correlationId,
        },
        client,
      );
      return updated.rows[0];
    });
  }

  async calculatePayrollRun(ctx: RequestContext, dto: RunPayrollDto) {
    return this.db.withTransaction(async (client) => {
      const employees = await client.query<{ id: string; full_name: string; base_salary: string }>(
        `SELECT id, full_name, base_salary::text
         FROM hr_employees
         WHERE organization_id = $1 AND employment_status IN ('ACTIVE', 'PROBATION')`,
        [dto.organizationId],
      );

      const components = await client.query<{
        code: string;
        name: string;
        component_type: 'EARNING' | 'DEDUCTION';
        calculation_mode: 'FIXED' | 'PCT_OF_BASE';
        default_value: string;
      }>(`SELECT * FROM hr_payroll_components WHERE is_active = TRUE`);

      const runNumber = `PAYRUN-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const runRes = await client.query<{ id: string }>(
        `INSERT INTO hr_payroll_runs (run_number, organization_id, period_start, period_end, status)
         VALUES ($1, $2, $3::date, $4::date, 'CALCULATED') RETURNING id`,
        [runNumber, dto.organizationId, dto.periodStart, dto.periodEnd],
      );
      const runId = runRes.rows[0]!.id;

      let totalGross = Money.zero('BDT');
      let totalDed = Money.zero('BDT');
      let totalNet = Money.zero('BDT');

      for (const emp of employees.rows) {
        const base = Money.of(emp.base_salary).roundMoney();
        const earnings: Money[] = [base];
        const deductions: Money[] = [];
        const breakdown: Array<{ code: string; type: string; amount: string }> = [
          { code: 'BASE_SALARY', type: 'EARNING', amount: base.toFixed2() },
        ];

        for (const comp of components.rows) {
          const amt =
            comp.calculation_mode === 'PCT_OF_BASE'
              ? base.percentage(comp.default_value).roundMoney()
              : Money.of(comp.default_value).roundMoney();
          if (comp.component_type === 'EARNING') {
            earnings.push(amt);
          } else {
            deductions.push(amt);
          }
          breakdown.push({ code: comp.code, type: comp.component_type, amount: amt.toFixed2() });
        }

        const gross = sumMoney(earnings).roundMoney();
        const ded = sumMoney(deductions).roundMoney();
        const net = gross.subtract(ded).roundMoney();

        totalGross = totalGross.add(gross);
        totalDed = totalDed.add(ded);
        totalNet = totalNet.add(net);

        await client.query(
          `INSERT INTO hr_payslips (payroll_run_id, employee_id, gross_pay, total_deductions, net_pay, breakdown)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
          [
            runId,
            emp.id,
            gross.toFixed2(),
            ded.toFixed2(),
            net.toFixed2(),
            JSON.stringify(breakdown),
          ],
        );
      }

      const updatedRun = await client.query(
        `UPDATE hr_payroll_runs
         SET total_gross = $2, total_deductions = $3, total_net = $4
         WHERE id = $1 RETURNING *`,
        [runId, totalGross.toFixed2(), totalDed.toFixed2(), totalNet.toFixed2()],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PAYROLL_RUN_CALCULATED',
          resourceType: 'hr_payroll_run',
          resourceId: runId,
          organizationId: dto.organizationId,
          correlationId: ctx.correlationId,
          afterState: {
            runNumber,
            employeeCount: employees.rows.length,
            totalNet: totalNet.toFixed2(),
          },
        },
        client,
      );

      return updatedRun.rows[0];
    });
  }

  async approvePayrollRun(ctx: RequestContext, runId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        run_number: string;
        organization_id: string;
        status: string;
        total_gross: string;
        total_net: string;
      }>(
        `SELECT id, run_number, organization_id, status, total_gross::text, total_net::text
         FROM hr_payroll_runs WHERE id = $1 FOR UPDATE`,
        [runId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrPayrollRun', runId);
      }
      const existing = existingRes.rows[0]!;
      assertHrOrganizationScope(ctx.actor, existing.organization_id);
      if (existing.status !== 'CALCULATED') {
        throw new ConflictError('Payroll run not in CALCULATED status');
      }

      const res = await client.query(
        `UPDATE hr_payroll_runs SET status = 'APPROVED', approved_by = $2, approved_at = NOW()
         WHERE id = $1 RETURNING *`,
        [runId, ctx.actor.userId],
      );

      if (this.outbox) {
        await this.outbox.enqueue(client, {
          eventType: 'PayrollRunApproved',
          aggregateType: 'hr_payroll_run',
          aggregateId: runId,
          correlationId: ctx.correlationId,
          payload: {
            runId,
            runNumber: existing.run_number,
            organizationId: existing.organization_id,
            totalGross: existing.total_gross,
            totalNet: existing.total_net,
            currency: 'BDT',
          },
        });
      }

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PAYROLL_RUN_APPROVED',
          resourceType: 'hr_payroll_run',
          resourceId: runId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
        },
        client,
      );

      return res.rows[0];
    });
  }

  async getPayrollRunById(actor: Pick<ActorPrincipal, 'roles' | 'scopes'>, runId: string) {
    const runRes = await this.db.query<{
      id: string;
      run_number: string;
      organization_id: string;
      period_start: string;
      period_end: string;
      status: string;
      total_gross: string;
      total_deductions: string;
      total_net: string;
      currency: string;
      approved_at: string | null;
      created_at: string;
    }>(
      `SELECT id, run_number, organization_id, period_start, period_end, status,
              total_gross::text, total_deductions::text, total_net::text, currency,
              approved_at, created_at
       FROM hr_payroll_runs WHERE id = $1`,
      [runId],
    );
    if (runRes.rows.length === 0) {
      throw new NotFoundError('HrPayrollRun', runId);
    }
    const run = runRes.rows[0]!;
    assertHrOrganizationScope(actor, run.organization_id);

    const slipsRes = await this.db.query(
      `SELECT ps.id, ps.payroll_run_id, ps.employee_id, e.employee_code,
              e.full_name AS employee_name, ps.gross_pay::text, ps.total_deductions::text,
              ps.net_pay::text, ps.currency, ps.breakdown, ps.created_at
       FROM hr_payslips ps
       JOIN hr_employees e ON e.id = ps.employee_id
       WHERE ps.payroll_run_id = $1
       ORDER BY e.full_name ASC`,
      [runId],
    );

    return { ...run, payslips: slipsRes.rows };
  }

  async markPayrollRunPaid(ctx: RequestContext, runId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        run_number: string;
        organization_id: string;
        status: string;
        total_gross: string;
        total_net: string;
      }>(
        `SELECT id, run_number, organization_id, status, total_gross::text, total_net::text
         FROM hr_payroll_runs WHERE id = $1 FOR UPDATE`,
        [runId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('HrPayrollRun', runId);
      }
      const existing = existingRes.rows[0]!;
      assertHrOrganizationScope(ctx.actor, existing.organization_id);
      if (existing.status !== 'APPROVED' && existing.status !== 'POSTED') {
        throw new ConflictError(`Only APPROVED or POSTED payroll runs can be marked PAID (current: ${existing.status})`);
      }

      const updated = await client.query(
        `UPDATE hr_payroll_runs SET status = 'PAID' WHERE id = $1 RETURNING *`,
        [runId],
      );

      if (this.outbox) {
        await this.outbox.enqueue(client, {
          eventType: 'PayrollRunApproved',
          aggregateType: 'hr_payroll_run',
          aggregateId: runId,
          correlationId: ctx.correlationId,
          payload: {
            runId,
            runNumber: existing.run_number,
            organizationId: existing.organization_id,
            totalGross: existing.total_gross,
            totalNet: existing.total_net,
            status: 'PAID',
            currency: 'BDT',
          },
        });
      }

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PAYROLL_RUN_MARKED_PAID',
          resourceType: 'hr_payroll_run',
          resourceId: runId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
          beforeState: { status: existing.status },
          afterState: { status: 'PAID' },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async getMyPayslips(actor: ActorPrincipal) {
    return this.db.withActorTransaction(actor, async (client) => {
      if (isVerifiedSuperAdmin(actor)) {
        const res = await client.query(
          `SELECT ps.*, pr.run_number, pr.period_start, pr.period_end, e.full_name AS employee_name
           FROM hr_payslips ps
           JOIN hr_employees e ON e.id = ps.employee_id
           JOIN hr_payroll_runs pr ON pr.id = ps.payroll_run_id
           ORDER BY pr.period_end DESC
           LIMIT 200`,
        );
        return res.rows;
      }
      const res = await client.query(
        `SELECT ps.*, pr.run_number, pr.period_start, pr.period_end
         FROM hr_payslips ps
         JOIN hr_employees e ON e.id = ps.employee_id
         JOIN hr_payroll_runs pr ON pr.id = ps.payroll_run_id
         WHERE e.user_id = $1
         ORDER BY pr.period_end DESC`,
        [actor.userId],
      );
      return res.rows;
    });
  }

  async listEmployees(actor: Pick<ActorPrincipal, 'roles' | 'scopes'>) {
    if (isVerifiedSuperAdmin(actor)) {
      const res = await this.db.query(
        `SELECT e.id, e.user_id, e.employee_code, e.organization_id, e.location_id,
                e.department_id, d.name AS department_name, e.full_name, e.employment_status,
                e.hire_date, e.base_salary::text, e.currency, e.created_at
         FROM hr_employees e
         LEFT JOIN hr_departments d ON d.id = e.department_id
         ORDER BY e.created_at DESC
         LIMIT 100`,
      );
      return res.rows;
    }

    const orgIds = getScopedOrganizationIds(actor);
    if (orgIds.length === 0) return [];

    const res = await this.db.query(
      `SELECT e.id, e.user_id, e.employee_code, e.organization_id, e.location_id,
              e.department_id, d.name AS department_name, e.full_name, e.employment_status,
              e.hire_date, e.base_salary::text, e.currency, e.created_at
       FROM hr_employees e
       LEFT JOIN hr_departments d ON d.id = e.department_id
       WHERE e.organization_id = ANY($1::uuid[])
       ORDER BY e.created_at DESC
       LIMIT 100`,
      [orgIds],
    );
    return res.rows;
  }

  async listLeaveRequests(actor: Pick<ActorPrincipal, 'roles' | 'scopes'>) {
    if (isVerifiedSuperAdmin(actor)) {
      const res = await this.db.query(
        `SELECT lr.id, lr.employee_id, e.full_name AS employee_name, lt.name AS leave_type_name,
                lr.start_date, lr.end_date, lr.days_count::text, lr.reason, lr.status, lr.created_at
         FROM hr_leave_requests lr
         LEFT JOIN hr_employees e ON e.id = lr.employee_id
         LEFT JOIN hr_leave_types lt ON lt.id = lr.leave_type_id
         ORDER BY lr.created_at DESC
         LIMIT 100`,
      );
      return res.rows;
    }

    const orgIds = getScopedOrganizationIds(actor);
    if (orgIds.length === 0) return [];

    const res = await this.db.query(
      `SELECT lr.id, lr.employee_id, e.full_name AS employee_name, lt.name AS leave_type_name,
              lr.start_date, lr.end_date, lr.days_count::text, lr.reason, lr.status, lr.created_at
       FROM hr_leave_requests lr
       JOIN hr_employees e ON e.id = lr.employee_id
       LEFT JOIN hr_leave_types lt ON lt.id = lr.leave_type_id
       WHERE e.organization_id = ANY($1::uuid[])
       ORDER BY lr.created_at DESC
       LIMIT 100`,
      [orgIds],
    );
    return res.rows;
  }

  async listPayrollRuns(actor: Pick<ActorPrincipal, 'roles' | 'scopes'>) {
    if (isVerifiedSuperAdmin(actor)) {
      const res = await this.db.query(
        `SELECT id, run_number, organization_id, period_start, period_end, status,
                total_gross::text, total_deductions::text, total_net::text, currency,
                approved_at, created_at
         FROM hr_payroll_runs
         ORDER BY created_at DESC
         LIMIT 100`,
      );
      return res.rows;
    }

    const orgIds = getScopedOrganizationIds(actor);
    if (orgIds.length === 0) return [];

    const res = await this.db.query(
      `SELECT id, run_number, organization_id, period_start, period_end, status,
              total_gross::text, total_deductions::text, total_net::text, currency,
              approved_at, created_at
       FROM hr_payroll_runs
       WHERE organization_id = ANY($1::uuid[])
       ORDER BY created_at DESC
       LIMIT 100`,
      [orgIds],
    );
    return res.rows;
  }
}

@ApiTags('HR & Payroll')
@ApiBearerAuth()
@Controller('hr')
export class HrController {
  constructor(private readonly hrService: HrService) {}

  @Get('departments')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'List HR departments within authorized organization scope' })
  listDepartments(@CurrentActor() actor: ActorPrincipal) {
    return this.hrService.listDepartments(actor);
  }

  @Post('departments')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Create HR department' })
  createDept(@Body() dto: CreateDepartmentDto) {
    return this.hrService.createDepartment(dto);
  }

  @Patch('departments/:id')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Update HR department' })
  updateDept(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDepartmentDto,
  ) {
    return this.hrService.updateDepartment(ctx, id, dto);
  }

  @Delete('departments/:id')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Soft-deactivate HR department (blocks with 409 if active employees exist)' })
  deactivateDept(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrService.deactivateDepartment(ctx, id);
  }

  @Get('employees')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'List employee profiles within authorized organization scope' })
  listEmployees(@CurrentActor() actor: ActorPrincipal) {
    return this.hrService.listEmployees(actor);
  }

  @Post('employees')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Create employee profile' })
  createEmp(@ReqContext() ctx: RequestContext, @Body() dto: CreateEmployeeDto) {
    return this.hrService.createEmployee(ctx, dto);
  }

  @Patch('employees/:id')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Update employee profile' })
  updateEmp(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEmployeeDto,
  ) {
    return this.hrService.updateEmployee(ctx, id, dto);
  }

  @Delete('employees/:id')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Soft-deactivate employee profile (sets employment_status to TERMINATED)' })
  deactivateEmp(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrService.deactivateEmployee(ctx, id);
  }

  @Get('positions')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'List HR positions within authorized organization scope' })
  listPositions(@CurrentActor() actor: ActorPrincipal) {
    return this.hrService.listPositions(actor);
  }

  @Post('positions')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Create HR position' })
  createPosition(@ReqContext() ctx: RequestContext, @Body() dto: CreatePositionDto) {
    return this.hrService.createPosition(ctx, dto);
  }

  @Patch('positions/:id')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Update HR position' })
  updatePosition(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePositionDto,
  ) {
    return this.hrService.updatePosition(ctx, id, dto);
  }

  @Delete('positions/:id')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Soft-deactivate HR position (409 if active employees hold it)' })
  deactivatePosition(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrService.deactivatePosition(ctx, id);
  }

  @Get('shifts')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'List HR shifts within authorized organization scope' })
  listShifts(@CurrentActor() actor: ActorPrincipal) {
    return this.hrService.listShifts(actor);
  }

  @Post('shifts')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Create HR shift' })
  createShift(@ReqContext() ctx: RequestContext, @Body() dto: CreateShiftDto) {
    return this.hrService.createShift(ctx, dto);
  }

  @Patch('shifts/:id')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Update HR shift' })
  updateShift(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateShiftDto,
  ) {
    return this.hrService.updateShift(ctx, id, dto);
  }

  @Delete('shifts/:id')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Soft-deactivate HR shift' })
  deactivateShift(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrService.deactivateShift(ctx, id);
  }

  @Get('rosters')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'List HR employee shift rosters within authorized organization scope' })
  listRosters(@CurrentActor() actor: ActorPrincipal) {
    return this.hrService.listRosters(actor);
  }

  @Post('rosters')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Create HR roster assignment' })
  createRoster(@ReqContext() ctx: RequestContext, @Body() dto: CreateRosterDto) {
    return this.hrService.createRoster(ctx, dto);
  }

  @Patch('rosters/:id')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Update HR roster assignment' })
  updateRoster(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRosterDto,
  ) {
    return this.hrService.updateRoster(ctx, id, dto);
  }

  @Delete('rosters/:id')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Soft-deactivate HR roster assignment' })
  deactivateRoster(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrService.deactivateRoster(ctx, id);
  }

  @Get('payroll/components')
  @RequirePermissions('hr:payroll:manage')
  @ApiOperation({ summary: 'List payroll earning/deduction components' })
  listComponents() {
    return this.hrService.listPayrollComponents();
  }

  @Post('payroll/components')
  @RequirePermissions('hr:payroll:manage')
  @ApiOperation({ summary: 'Configure payroll earning/deduction component' })
  createComponent(@Body() dto: CreatePayrollComponentDto) {
    return this.hrService.createPayrollComponent(dto);
  }

  @Patch('payroll/components/:id')
  @RequirePermissions('hr:payroll:manage')
  @ApiOperation({ summary: 'Update payroll earning/deduction component' })
  updateComponent(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePayrollComponentDto,
  ) {
    return this.hrService.updatePayrollComponent(ctx, id, dto);
  }

  @Delete('payroll/components/:id')
  @RequirePermissions('hr:payroll:manage')
  @ApiOperation({ summary: 'Soft-deactivate payroll component' })
  deactivateComponent(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrService.deactivatePayrollComponent(ctx, id);
  }

  @Get('leave-types')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'List leave types' })
  listLeaveTypes() {
    return this.hrService.listLeaveTypes();
  }

  @Post('leave-types')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Create leave type' })
  createLeaveType(@Body() dto: CreateLeaveTypeDto) {
    return this.hrService.createLeaveType(dto);
  }

  @Patch('leave-types/:id')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Update leave type' })
  updateLeaveType(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLeaveTypeDto,
  ) {
    return this.hrService.updateLeaveType(ctx, id, dto);
  }

  @Delete('leave-types/:id')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Soft-deactivate leave type (blocks with 409 if pending leave requests exist)' })
  deactivateLeaveType(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrService.deactivateLeaveType(ctx, id);
  }

  @Get('leave-requests')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'List employee leave requests within authorized organization scope' })
  listLeaveRequests(@CurrentActor() actor: ActorPrincipal) {
    return this.hrService.listLeaveRequests(actor);
  }

  @Post('leave-requests')
  @RequirePermissions('hr:leave:request')
  @ApiOperation({ summary: 'Submit employee leave request (enforces employee ownership)' })
  requestLeave(@ReqContext() ctx: RequestContext, @Body() dto: CreateLeaveRequestDto) {
    return this.hrService.requestLeave(ctx, dto);
  }

  @Post('leave-requests/:id/approve')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Approve leave request' })
  approveLeave(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrService.approveLeave(ctx, id);
  }

  @Post('leave-requests/:id/reject')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Reject pending leave request' })
  rejectLeave(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LeaveDecisionReasonDto,
  ) {
    return this.hrService.rejectLeave(ctx, id, dto);
  }

  @Post('leave-requests/:id/cancel')
  @RequirePermissions('hr:leave:request')
  @ApiOperation({ summary: 'Cancel own pending leave request' })
  cancelLeave(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrService.cancelLeave(ctx, id);
  }

  @Get('attendance')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'List employee attendance logs within authorized organization scope' })
  listAttendance(@CurrentActor() actor: ActorPrincipal) {
    return this.hrService.listAttendance(actor);
  }

  @Post('attendance')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Record employee attendance check-in' })
  recordAttendance(@Body() dto: RecordAttendanceDto) {
    return this.hrService.recordAttendance(dto);
  }

  @Patch('attendance/:id/checkout')
  @RequirePermissions('hr:manage')
  @ApiOperation({ summary: 'Record employee attendance check-out timestamp' })
  checkoutAttendance(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttendanceCheckoutDto,
  ) {
    return this.hrService.checkoutAttendance(ctx, id, dto);
  }

  @Get('payroll/runs')
  @RequirePermissions('hr:payroll:manage')
  @ApiOperation({ summary: 'List calculated and approved payroll runs within authorized organization scope' })
  listPayrollRuns(@CurrentActor() actor: ActorPrincipal) {
    return this.hrService.listPayrollRuns(actor);
  }

  @Get('payroll/runs/:id')
  @RequirePermissions('hr:payroll:manage')
  @ApiOperation({ summary: 'Get payroll run detail with itemized employee payslips' })
  getPayrollRun(@CurrentActor() actor: ActorPrincipal, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrService.getPayrollRunById(actor, id);
  }

  @Post('payroll/runs')
  @RequirePermissions('hr:payroll:manage')
  @ApiOperation({
    summary: 'Calculate payroll run and generate payslips from configurable components',
  })
  runPayroll(@ReqContext() ctx: RequestContext, @Body() dto: RunPayrollDto) {
    return this.hrService.calculatePayrollRun(ctx, dto);
  }

  @Post('payroll/runs/:id/approve')
  @RequirePermissions('hr:payroll:approve')
  @ApiOperation({ summary: 'Approve calculated payroll run and emit PayrollRunApproved' })
  approvePayroll(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrService.approvePayrollRun(ctx, id);
  }

  @Post('payroll/runs/:id/mark-paid')
  @RequirePermissions('hr:payroll:approve')
  @ApiOperation({ summary: 'Mark an approved payroll run as PAID' })
  markPayrollPaid(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrService.markPayrollRunPaid(ctx, id);
  }

  @Get('me/payslips')
  @RequirePermissions('hr:payslips:self')
  @ApiOperation({ summary: 'View authenticated employee payslips' })
  myPayslips(@CurrentActor() actor: ActorPrincipal) {
    return this.hrService.getMyPayslips(actor);
  }
}

@Module({
  controllers: [HrController],
  providers: [HrService],
  exports: [HrService],
})
export class HrModule {}
