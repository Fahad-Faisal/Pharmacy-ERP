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
import { ReqContext } from '../../common/context/request-context';
import type { RequestContext } from '../../common/context/request-context';
import { Public, RequirePermissions } from '../../common/decorators/auth.decorators';
import {
  CreateCategoryDto,
  CreateGenericDto,
  CreateManufacturerDto,
  CreateProductDto,
  CreateSubstitutionRuleDto,
  ListProductsQueryDto,
  UpdateCategoryDto,
  UpdateGenericDto,
  UpdateManufacturerDto,
  UpdateProductDto,
  UpdateSubstitutionRuleDto,
} from './dto/catalog.dto';
import { CatalogService } from './catalog.service';

@ApiTags('Product Catalog')
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @ApiBearerAuth()
  @Post('generics')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Create a generic medicine definition' })
  createGeneric(@ReqContext() ctx: RequestContext, @Body() dto: CreateGenericDto) {
    return this.catalogService.createGeneric(ctx, dto);
  }

  @ApiBearerAuth()
  @Patch('generics/:id')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Update a generic medicine definition' })
  updateGeneric(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGenericDto,
  ) {
    return this.catalogService.updateGeneric(ctx, id, dto);
  }

  @ApiBearerAuth()
  @Delete('generics/:id')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Delete an unused generic medicine definition' })
  deleteGeneric(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.deleteGeneric(ctx, id);
  }

  @ApiBearerAuth()
  @Post('manufacturers')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Create a pharmaceutical manufacturer' })
  createManufacturer(@ReqContext() ctx: RequestContext, @Body() dto: CreateManufacturerDto) {
    return this.catalogService.createManufacturer(ctx, dto);
  }

  @ApiBearerAuth()
  @Patch('manufacturers/:id')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Update a pharmaceutical manufacturer' })
  updateManufacturer(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateManufacturerDto,
  ) {
    return this.catalogService.updateManufacturer(ctx, id, dto);
  }

  @ApiBearerAuth()
  @Delete('manufacturers/:id')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Deactivate a pharmaceutical manufacturer' })
  deactivateManufacturer(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.deactivateManufacturer(ctx, id);
  }

  @ApiBearerAuth()
  @Get('generics')
  @RequirePermissions('catalog:read')
  @ApiOperation({ summary: 'List generic medicine definitions' })
  listGenerics() {
    return this.catalogService.listGenerics();
  }

  @ApiBearerAuth()
  @Get('manufacturers')
  @RequirePermissions('catalog:read')
  @ApiOperation({ summary: 'List active pharmaceutical manufacturers' })
  listManufacturers() {
    return this.catalogService.listManufacturers();
  }

  @Public()
  @Get('categories')
  @ApiOperation({ summary: 'List active public medicine categories' })
  listCategories() {
    return this.catalogService.listCategories();
  }

  @ApiBearerAuth()
  @Post('categories')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Create a product category' })
  createCategory(@ReqContext() ctx: RequestContext, @Body() dto: CreateCategoryDto) {
    return this.catalogService.createCategory(ctx, dto);
  }

  @ApiBearerAuth()
  @Patch('categories/:id')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Update a product category' })
  updateCategory(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.catalogService.updateCategory(ctx, id, dto);
  }

  @ApiBearerAuth()
  @Delete('categories/:id')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Deactivate a product category' })
  deactivateCategory(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.deactivateCategory(ctx, id);
  }

  @ApiBearerAuth()
  @Post('products')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Create a medicine product in catalog' })
  createProduct(@ReqContext() ctx: RequestContext, @Body() dto: CreateProductDto) {
    return this.catalogService.createProduct(ctx, dto);
  }

  @Public()
  @Get('products')
  @ApiOperation({ summary: 'Search & filter active medicines in catalog' })
  listProducts(@Query() query: ListProductsQueryDto) {
    return this.catalogService.listProducts(query);
  }

  @Public()
  @Get('products/:id')
  @ApiOperation({ summary: 'Get medicine product details' })
  getProduct(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.getProductById(id);
  }

  @ApiBearerAuth()
  @Patch('products/:id')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Update a medicine product' })
  updateProduct(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.catalogService.updateProduct(ctx, id, dto);
  }

  @ApiBearerAuth()
  @Delete('products/:id')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Archive (soft-deactivate) a medicine product' })
  archiveProduct(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.archiveProduct(ctx, id);
  }

  @ApiBearerAuth()
  @Post('substitutions')
  @RequirePermissions('catalog:substitutions:approve')
  @ApiOperation({ summary: 'Register pharmacist-approved substitution rule' })
  createSubstitution(@ReqContext() ctx: RequestContext, @Body() dto: CreateSubstitutionRuleDto) {
    return this.catalogService.createSubstitutionRule(ctx, dto);
  }

  @ApiBearerAuth()
  @Patch('substitutions/:id')
  @RequirePermissions('catalog:substitutions:approve')
  @ApiOperation({ summary: 'Update a medicine substitution rule' })
  updateSubstitution(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSubstitutionRuleDto,
  ) {
    return this.catalogService.updateSubstitutionRule(ctx, id, dto);
  }

  @ApiBearerAuth()
  @Delete('substitutions/:id')
  @RequirePermissions('catalog:substitutions:approve')
  @ApiOperation({ summary: 'Deactivate a medicine substitution rule' })
  deactivateSubstitution(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.deactivateSubstitutionRule(ctx, id);
  }

  @ApiBearerAuth()
  @Get('products/:id/substitutions')
  @RequirePermissions('catalog:read')
  @ApiOperation({ summary: 'Get approved substitution alternatives for a medicine' })
  getSubstitutes(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.getSubstitutes(id);
  }
}
