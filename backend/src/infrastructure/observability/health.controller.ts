import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/auth.decorators';
import { DatabaseService } from '../database/database.service';
import { CacheService } from '../redis/redis-cache.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly db: DatabaseService,
    private readonly cache: CacheService,
  ) {}

  @Public()
  @Get('live')
  @ApiOperation({ summary: 'Liveness probe' })
  live() {
    return {
      status: 'UP',
      service: 'caregrid-pharmacy-erp',
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe verifying PostgreSQL and Cache connectivity' })
  async ready() {
    const dbOk = await this.db.ping();
    const cacheOk = await this.cache.ping();
    return {
      status: dbOk ? 'READY' : 'DEGRADED',
      checks: {
        postgresql: dbOk ? 'UP' : 'DOWN',
        cache: cacheOk ? 'UP' : 'DOWN',
      },
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get()
  @ApiOperation({ summary: 'Overall health status' })
  async summary() {
    return this.ready();
  }
}
