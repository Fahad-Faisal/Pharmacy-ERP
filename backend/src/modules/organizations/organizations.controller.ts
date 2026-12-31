import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNumber } from 'class-validator';
import { CurrentActor, ReqContext } from '../../common/context/request-context';
import type { ActorPrincipal, RequestContext } from '../../common/context/request-context';
import { Public, RequirePermissions } from '../../common/decorators/auth.decorators';
import { PaginationQueryDto } from '../../common/pagination/pagination.dto';
import {
  CreateDeliveryZoneDto,
  CreateLocationDto,
  CreateOperationalRegionDto,
  CreateOrganizationDto,
  ListLocationsQueryDto,
  UpdateDeliveryZoneDto,
  UpdateLocationDto,
  UpdateOperationalRegionDto,
  UpdateOrganizationDto,
} from './dto/organizations.dto';
import { OrganizationsService } from './organizations.service';

class NearbyZonesQueryDto {
  @ApiProperty({ example: 23.7261, description: 'WGS84 latitude' })
  @Type(() => Number)
  @IsNumber()
  latitude!: number;

  @ApiProperty({ example: 90.3976, description: 'WGS84 longitude' })
  @Type(() => Number)
  @IsNumber()
  longitude!: number;
}

@ApiTags('Organizations & Locations')
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly orgService: OrganizationsService) {}

  @ApiBearerAuth()
  @Post()
  @RequirePermissions('organizations:manage')
  @ApiOperation({ summary: 'Create an organization (Global Admin)' })
  createOrg(@ReqContext() ctx: RequestContext, @Body() dto: CreateOrganizationDto) {
    return this.orgService.createOrganization(ctx, dto);
  }

  @ApiBearerAuth()
  @Get()
  @RequirePermissions('organizations:read')
  @ApiOperation({ summary: 'List organizations within actor scope' })
  listOrgs(@CurrentActor() actor: ActorPrincipal, @Query() query: PaginationQueryDto) {
    return this.orgService.listOrganizations(actor, query);
  }

  @ApiBearerAuth()
  @Post('regions')
  @RequirePermissions('organizations:manage')
  @ApiOperation({ summary: 'Create operational region (e.g. Dhaka, Gazipur)' })
  createRegion(@ReqContext() ctx: RequestContext, @Body() dto: CreateOperationalRegionDto) {
    return this.orgService.createRegion(ctx, dto);
  }

  @Public()
  @Get('regions')
  @ApiOperation({ summary: 'List active operational regions' })
  listRegions() {
    return this.orgService.listRegions();
  }

  @ApiBearerAuth()
  @Patch('regions/:id')
  @RequirePermissions('organizations:manage')
  @ApiOperation({ summary: 'Update operational region details' })
  updateRegion(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOperationalRegionDto,
  ) {
    return this.orgService.updateRegion(ctx, id, dto);
  }

  @ApiBearerAuth()
  @Delete('regions/:id')
  @RequirePermissions('organizations:manage')
  @ApiOperation({ summary: 'Deactivate operational region' })
  deactivateRegion(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orgService.deactivateRegion(ctx, id);
  }

  @ApiBearerAuth()
  @Post('locations')
  @RequirePermissions('locations:manage')
  @ApiOperation({ summary: 'Create a warehouse, branch, partner branch, or pickup point' })
  createLocation(@ReqContext() ctx: RequestContext, @Body() dto: CreateLocationDto) {
    return this.orgService.createLocation(ctx, dto);
  }

  @ApiBearerAuth()
  @Get('locations')
  @RequirePermissions('locations:read')
  @ApiOperation({ summary: 'List locations within actor scope' })
  listLocations(@CurrentActor() actor: ActorPrincipal, @Query() query: ListLocationsQueryDto) {
    return this.orgService.listLocations(actor, query);
  }

  @ApiBearerAuth()
  @Get('locations/:id')
  @RequirePermissions('locations:read')
  @ApiOperation({ summary: 'Get location details (scoped)' })
  getLocation(@CurrentActor() actor: ActorPrincipal, @Param('id', ParseUUIDPipe) id: string) {
    return this.orgService.getLocation(actor, id);
  }

  @ApiBearerAuth()
  @Patch('locations/:id')
  @RequirePermissions('locations:manage')
  @ApiOperation({ summary: 'Update location details (scoped)' })
  updateLocation(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLocationDto,
  ) {
    return this.orgService.updateLocation(ctx, id, dto);
  }

  @ApiBearerAuth()
  @Delete('locations/:id')
  @RequirePermissions('locations:manage')
  @ApiOperation({ summary: 'Deactivate location (blocked if stock balances > 0)' })
  deactivateLocation(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orgService.deactivateLocation(ctx, id);
  }

  @ApiBearerAuth()
  @Get('delivery-zones')
  @RequirePermissions('locations:read')
  @ApiOperation({ summary: 'List all delivery zones' })
  listDeliveryZones() {
    return this.orgService.listDeliveryZones();
  }

  @ApiBearerAuth()
  @Post('delivery-zones')
  @RequirePermissions('locations:manage')
  @ApiOperation({ summary: 'Create a delivery zone with PostGIS/Haversine coverage' })
  createDeliveryZone(@ReqContext() ctx: RequestContext, @Body() dto: CreateDeliveryZoneDto) {
    return this.orgService.createDeliveryZone(ctx, dto);
  }

  @Public()
  @Get('delivery-zones/match')
  @ApiOperation({ summary: 'Find active delivery zones covering a coordinate pair' })
  findZones(@Query() query: NearbyZonesQueryDto) {
    return this.orgService.findZonesNear(query.latitude, query.longitude);
  }

  @ApiBearerAuth()
  @Patch('delivery-zones/:id')
  @RequirePermissions('locations:manage')
  @ApiOperation({ summary: 'Update delivery zone parameters' })
  updateDeliveryZone(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDeliveryZoneDto,
  ) {
    return this.orgService.updateDeliveryZone(ctx, id, dto);
  }

  @ApiBearerAuth()
  @Delete('delivery-zones/:id')
  @RequirePermissions('locations:manage')
  @ApiOperation({ summary: 'Deactivate delivery zone' })
  deactivateDeliveryZone(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orgService.deactivateDeliveryZone(ctx, id);
  }

  @ApiBearerAuth()
  @Get(':id')
  @RequirePermissions('organizations:read')
  @ApiOperation({ summary: 'Get organization details (scoped)' })
  getOrg(@CurrentActor() actor: ActorPrincipal, @Param('id', ParseUUIDPipe) id: string) {
    return this.orgService.getOrganization(actor, id);
  }

  @ApiBearerAuth()
  @Patch(':id')
  @RequirePermissions('organizations:manage')
  @ApiOperation({ summary: 'Update organization details (scoped)' })
  updateOrg(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrganizationDto,
  ) {
    return this.orgService.updateOrganization(ctx, id, dto);
  }

  @ApiBearerAuth()
  @Delete(':id')
  @RequirePermissions('organizations:manage')
  @ApiOperation({ summary: 'Deactivate organization (blocked if active locations exist)' })
  deactivateOrg(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orgService.deactivateOrganization(ctx, id);
  }
}
