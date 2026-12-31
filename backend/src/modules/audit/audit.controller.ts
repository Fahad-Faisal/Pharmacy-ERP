import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID } from 'class-validator';
import { CurrentActor } from '../../common/context/request-context';
import type { ActorPrincipal } from '../../common/context/request-context';
import { RequirePermissions } from '../../common/decorators/auth.decorators';
import { PaginationQueryDto } from '../../common/pagination/pagination.dto';
import { AuditService } from './audit.service';

export class QueryAuditLogsDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  resourceType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  resourceId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  action?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  organizationId?: string;
}

@ApiTags('Audit')
@ApiBearerAuth()
@Controller('audit')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get('logs')
  @RequirePermissions('audit:read')
  @ApiOperation({ summary: 'Query immutable business audit logs (scoped)' })
  async list(@CurrentActor() actor: ActorPrincipal, @Query() query: QueryAuditLogsDto) {
    return this.auditService.queryLogs(actor, query);
  }
}
