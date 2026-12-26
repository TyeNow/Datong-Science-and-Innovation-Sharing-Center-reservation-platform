import { Module } from "@nestjs/common";
import { V2Module } from "../v2/v2.module";
import { ExportsController } from "./exports.controller";
import { ExportsService } from "./exports.service";

@Module({
  imports: [V2Module],
  controllers: [ExportsController],
  providers: [ExportsService],
})
export class ExportsModule {}
