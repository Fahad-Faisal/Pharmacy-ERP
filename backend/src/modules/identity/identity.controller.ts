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
import { Public, RequirePermissions } from '../../common/decorators/auth.decorators';
import {
  AssignRoleDto,
  CreateRoleDto,
  CreateUserDto,
  ListUsersQueryDto,
  RegisterCustomerDto,
  UpdateRoleDto,
  UpdateSelfProfileDto,
  UpdateUserDto,
  UpdateUserStatusDto,
} from './dto/identity.dto';
import { IdentityService } from './identity.service';

@ApiTags('Identity & RBAC')
@Controller('identity')
export class IdentityController {
  constructor(private readonly identityService: IdentityService) {}

  @Public()
  @Post('register/customer')
  @ApiOperation({
    summary: 'Self-register a customer account (strictly CUSTOMER role, SELF scope)',
  })
  async registerCustomer(@Body() dto: RegisterCustomerDto) {
    return this.identityService.registerCustomer(dto);
  }

  @ApiBearerAuth()
  @Get('me')
  @ApiOperation({ summary: 'Get authenticated actor profile, roles, permissions, and scopes' })
  me(@CurrentActor() actor: ActorPrincipal) {
    return this.identityService.getCurrentProfile(actor);
  }

  @ApiBearerAuth()
  @Patch('me')
  @ApiOperation({ summary: 'Update authenticated user own fullName or phone' })
  async updateMe(@ReqContext() ctx: RequestContext, @Body() dto: UpdateSelfProfileDto) {
    return this.identityService.updateSelfProfile(ctx, dto);
  }

  @ApiBearerAuth()
  @Get('users')
  @RequirePermissions('identity:users:read')
  @ApiOperation({ summary: 'List users within authorized scope' })
  async listUsers(@CurrentActor() actor: ActorPrincipal, @Query() query: ListUsersQueryDto) {
    return this.identityService.listUsers(actor, query);
  }

  @ApiBearerAuth()
  @Get('users/:id')
  @RequirePermissions('identity:users:read')
  @ApiOperation({ summary: 'Get user profile with assigned roles and scopes' })
  async getUser(
    @CurrentActor() actor: ActorPrincipal,
    @Param('id', ParseUUIDPipe) userId: string,
  ) {
    return this.identityService.getUserById(actor, userId);
  }

  @ApiBearerAuth()
  @Post('users')
  @RequirePermissions('identity:users:manage')
  @ApiOperation({ summary: 'Provision staff, partner, or rider user account' })
  async createUser(@ReqContext() ctx: RequestContext, @Body() dto: CreateUserDto) {
    return this.identityService.createUser(ctx, dto);
  }

  @ApiBearerAuth()
  @Patch('users/:id')
  @RequirePermissions('identity:users:manage')
  @ApiOperation({ summary: 'Update user profile details (name, phone, externalAuthId, MFA)' })
  async updateUser(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.identityService.updateUser(ctx, userId, dto);
  }

  @ApiBearerAuth()
  @Post('users/:id/roles')
  @RequirePermissions('identity:roles:assign')
  @ApiOperation({ summary: 'Assign a scoped role to a user' })
  async assignRole(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) userId: string,
    @Body() dto: AssignRoleDto,
  ) {
    return this.identityService.assignRole(ctx, userId, dto);
  }

  @ApiBearerAuth()
  @Delete('users/:id/roles/:assignmentId')
  @RequirePermissions('identity:roles:assign')
  @ApiOperation({ summary: 'Revoke a scoped role assignment from a user' })
  async revokeRole(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) userId: string,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string,
  ) {
    return this.identityService.revokeRoleAssignment(ctx, userId, assignmentId);
  }

  @ApiBearerAuth()
  @Patch('users/:id/status')
  @RequirePermissions('identity:users:manage')
  @ApiOperation({ summary: 'Activate, suspend, or deactivate a user account' })
  async updateStatus(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.identityService.updateUserStatus(ctx, userId, dto);
  }

  @ApiBearerAuth()
  @Get('roles')
  @RequirePermissions('identity:roles:read')
  @ApiOperation({ summary: 'List RBAC roles and their mapped permissions' })
  async listRoles() {
    return this.identityService.listRoles();
  }

  @ApiBearerAuth()
  @Post('roles')
  @RequirePermissions('identity:roles:manage')
  @ApiOperation({ summary: 'Create a custom RBAC role (Global Admin only)' })
  async createRole(@ReqContext() ctx: RequestContext, @Body() dto: CreateRoleDto) {
    return this.identityService.createRole(ctx, dto);
  }

  @ApiBearerAuth()
  @Patch('roles/:id')
  @RequirePermissions('identity:roles:manage')
  @ApiOperation({ summary: 'Update a role name, description, or mapped permissions' })
  async updateRole(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) roleId: string,
    @Body() dto: UpdateRoleDto,
  ) {
    return this.identityService.updateRole(ctx, roleId, dto);
  }

  @ApiBearerAuth()
  @Delete('roles/:id')
  @RequirePermissions('identity:roles:manage')
  @ApiOperation({ summary: 'Delete an unused custom RBAC role' })
  async deleteRole(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) roleId: string,
  ) {
    return this.identityService.deleteRole(ctx, roleId);
  }

  @ApiBearerAuth()
  @Get('permissions')
  @RequirePermissions('identity:roles:read')
  @ApiOperation({ summary: 'List available RBAC permissions' })
  async listPermissions() {
    return this.identityService.listPermissions();
  }

  @ApiBearerAuth()
  @Get('security-events')
  @RequirePermissions('audit:read')
  @ApiOperation({ summary: 'List recent identity and authentication security events' })
  async listSecurityEvents(@CurrentActor() actor: ActorPrincipal) {
    return this.identityService.listSecurityEvents(actor);
  }
}
