import { Module } from "@nestjs/common";
import { LabsModule } from "../labs/labs.module";
import { MigrationsController } from "./migrations.controller";
import { MigrationsService } from "./migrations.service";

@Module({
  imports: [LabsModule],
  controllers: [MigrationsController],
  providers: [MigrationsService],
})
export class MigrationsModule {}
