import { Module } from "@nestjs/common";
import { AuditModule } from "../audit-logs/audit.module";
import { ClassesController } from "./classes.controller";
import { ClassRegistryService } from "./classes.service";
import { MyTeacherClassesController, TeacherClassesController } from "./teacher-class.controller";

@Module({
  imports: [AuditModule],
  controllers: [ClassesController, TeacherClassesController, MyTeacherClassesController],
  providers: [ClassRegistryService],
  // 导出给班级画像、共建列表、鉴权模块复用同一套「谁能看哪个班」的口径。
  exports: [ClassRegistryService],
})
export class ClassesModule {}
