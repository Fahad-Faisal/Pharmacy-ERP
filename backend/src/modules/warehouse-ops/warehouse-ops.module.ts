import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { WarehouseOpsController } from './warehouse-ops.controller';
import { WarehouseOpsService } from './warehouse-ops.service';

@Module({
  imports: [InventoryModule],
  controllers: [WarehouseOpsController],
  providers: [WarehouseOpsService],
  exports: [WarehouseOpsService],
})
export class WarehouseOpsModule {}
