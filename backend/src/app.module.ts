import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { appConfig } from './config/app.config';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { CorrelationInterceptor } from './common/interceptors/correlation.interceptor';
import { IdempotencyInterceptor } from './common/interceptors/idempotency.interceptor';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response-envelope.interceptor';
import { InfrastructureModule } from './infrastructure/infrastructure.module';
import { StorageController } from './infrastructure/storage/storage.controller';
import { AdministrationModule } from './modules/administration/administration.module';
import { AuditModule } from './modules/audit/audit.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { CustomersModule } from './modules/customers/customers.module';
import { FinanceModule } from './modules/finance/finance.module';
import { HrModule } from './modules/hr/hr.module';
import { IdentityModule } from './modules/identity/identity.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { LogisticsModule } from './modules/logistics/logistics.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OrdersModule } from './modules/orders/orders.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { PartnersModule } from './modules/partners/partners.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { PickupPointsModule } from './modules/pickup-points/pickup-points.module';
import { PrescriptionsModule } from './modules/prescriptions/prescriptions.module';
import { PricingModule } from './modules/pricing/pricing.module';
import { ProcurementModule } from './modules/procurement/procurement.module';
import { ReportingModule } from './modules/reporting/reporting.module';
import { WarehouseOpsModule } from './modules/warehouse-ops/warehouse-ops.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig],
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 200,
      },
    ]),
    InfrastructureModule,
    AuditModule,
    IdentityModule,
    OrganizationsModule,
    CatalogModule,
    PricingModule,
    InventoryModule,
    ProcurementModule,
    CustomersModule,
    PrescriptionsModule,
    OrdersModule,
    PaymentsModule,
    PartnersModule,
    WarehouseOpsModule,
    LogisticsModule,
    PickupPointsModule,
    FinanceModule,
    HrModule,
    NotificationsModule,
    ReportingModule,
    AdministrationModule,
  ],
  controllers: [StorageController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: CorrelationInterceptor },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
  ],
})
export class AppModule {}
