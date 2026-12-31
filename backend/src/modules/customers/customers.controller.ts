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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, ReqContext } from '../../common/context/request-context';
import type { ActorPrincipal, RequestContext } from '../../common/context/request-context';
import { RequirePermissions } from '../../common/decorators/auth.decorators';
import {
  CreateAddressDto,
  CreatePatientDto,
  ListCustomersQueryDto,
  RecordConsentDto,
  UpdateAddressDto,
  UpdateCustomerProfileDto,
  UpdateCustomerStatusDto,
  UpdatePatientDto,
} from './dto/customers.dto';
import { CustomersService } from './customers.service';

@ApiTags('Customers & Patients')
@ApiBearerAuth()
@Controller('customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get()
  @RequirePermissions('orders:read:all')
  @ApiOperation({
    summary: 'List commercial customer summaries for ERP support (excludes clinical PHI)',
  })
  listCustomers(@Query() query: ListCustomersQueryDto) {
    return this.customersService.listCustomersForSupport(query);
  }

  @Get('me/profile')
  @RequirePermissions('customers:self')
  @ApiOperation({ summary: 'Get authenticated customer profile' })
  getProfile(@CurrentActor() actor: ActorPrincipal) {
    return this.customersService.getOrEnsureCustomerProfile(actor);
  }

  @Patch('me/profile')
  @RequirePermissions('customers:self')
  @ApiOperation({ summary: 'Update authenticated customer profile preferences and contact info' })
  updateProfile(@ReqContext() ctx: RequestContext, @Body() dto: UpdateCustomerProfileDto) {
    return this.customersService.updateMyProfile(ctx, dto);
  }

  @Post('me/patients')
  @RequirePermissions('customers:self')
  @ApiOperation({ summary: 'Add a patient profile (self or family member)' })
  addPatient(@ReqContext() ctx: RequestContext, @Body() dto: CreatePatientDto) {
    return this.customersService.addPatient(ctx, dto);
  }

  @Get('me/patients')
  @RequirePermissions('customers:self')
  @ApiOperation({ summary: 'List patient profiles belonging to authenticated customer' })
  listPatients(@CurrentActor() actor: ActorPrincipal) {
    return this.customersService.listMyPatients(actor);
  }

  @Patch('me/patients/:id')
  @RequirePermissions('customers:self')
  @ApiOperation({ summary: 'Update a patient profile belonging to authenticated customer' })
  updatePatient(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePatientDto,
  ) {
    return this.customersService.updateMyPatient(ctx, id, dto);
  }

  @Delete('me/patients/:id')
  @RequirePermissions('customers:self')
  @ApiOperation({ summary: 'Deactivate a patient profile belonging to authenticated customer' })
  deletePatient(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.customersService.deleteMyPatient(ctx, id);
  }

  @Post('me/addresses')
  @RequirePermissions('customers:self')
  @ApiOperation({ summary: 'Add a delivery address for authenticated customer' })
  addAddress(@ReqContext() ctx: RequestContext, @Body() dto: CreateAddressDto) {
    return this.customersService.addAddress(ctx, dto);
  }

  @Get('me/addresses')
  @RequirePermissions('customers:self')
  @ApiOperation({ summary: 'List delivery addresses belonging to authenticated customer' })
  listAddresses(@CurrentActor() actor: ActorPrincipal) {
    return this.customersService.listMyAddresses(actor);
  }

  @Patch('me/addresses/:id')
  @RequirePermissions('customers:self')
  @ApiOperation({ summary: 'Update a delivery address belonging to authenticated customer' })
  updateAddress(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAddressDto,
  ) {
    return this.customersService.updateMyAddress(ctx, id, dto);
  }

  @Delete('me/addresses/:id')
  @RequirePermissions('customers:self')
  @ApiOperation({ summary: 'Delete an unused delivery address' })
  deleteAddress(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.customersService.deleteMyAddress(ctx, id);
  }

  @Get('me/consents')
  @RequirePermissions('customers:self')
  @ApiOperation({ summary: 'List recorded consents for authenticated customer' })
  listConsents(@CurrentActor() actor: ActorPrincipal) {
    return this.customersService.listMyConsents(actor);
  }

  @Post('me/consents')
  @RequirePermissions('customers:self')
  @ApiOperation({ summary: 'Record customer consent' })
  recordConsent(@ReqContext() ctx: RequestContext, @Body() dto: RecordConsentDto) {
    return this.customersService.recordConsent(ctx, dto);
  }

  @Get(':id')
  @RequirePermissions('orders:read:all')
  @ApiOperation({ summary: 'Get commercial customer summary by ID for ERP support' })
  getCustomer(@Param('id', ParseUUIDPipe) id: string) {
    return this.customersService.getCustomerForSupport(id);
  }

  @Patch(':id/status')
  @RequirePermissions('orders:manage')
  @ApiOperation({ summary: 'Update customer account commercial status (ACTIVE/SUSPENDED/CLOSED)' })
  updateCustomerStatus(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomerStatusDto,
  ) {
    return this.customersService.updateCustomerStatus(ctx, id, dto);
  }
}
