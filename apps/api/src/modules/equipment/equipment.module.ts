import { Module } from "@nestjs/common";
import { EquipmentController } from "./equipment.controller";
import { EquipmentService } from "./equipment.service";
import { EquipmentLoanController } from "./equipment-loan.controller";
import { EquipmentLoanService } from "./equipment-loan.service";

/**
 * V2.2 实验器材模块：器材主数据、实验室挂接、Excel 批量、可溯源使用率。
 * V2.4 追加：器材领用 — 归还 — 损耗闭环与库存台账。
 */
@Module({
  controllers: [EquipmentController, EquipmentLoanController],
  providers: [EquipmentService, EquipmentLoanService],
  exports: [EquipmentService, EquipmentLoanService],
})
export class EquipmentModule {}
