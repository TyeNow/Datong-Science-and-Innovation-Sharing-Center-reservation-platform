import { Module } from "@nestjs/common";
import { RecycleBinController } from "./recycle-bin.controller";
import { RecycleBinService } from "./recycle-bin.service";

/** V2.2 统一回收站：批量软删、整行快照、审计留痕、一键恢复。 */
@Module({
  controllers: [RecycleBinController],
  providers: [RecycleBinService],
  exports: [RecycleBinService],
})
export class RecycleBinModule {}
