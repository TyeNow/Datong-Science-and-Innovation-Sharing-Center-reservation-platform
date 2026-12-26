import { Module } from "@nestjs/common";
import { NotificationsRepository } from "../notifications/notifications.repository";
import { V2Controller } from "./v2.controller";
import { V2Service } from "./v2.service";
import { V2ExtController } from "./v2-ext.controller";
import { V2ExtService } from "./v2-ext.service";
import { GrowthPipelineService } from "./growth-pipeline.service";
import { GrowthSuiteService } from "./growth-suite.service";
import { FunnelService } from "./funnel.service";
import { GrowthSuiteController } from "./growth-suite.controller";
import { UploadsModule } from "../uploads/uploads.module";
import { SafetyCheckService } from "./safety-check.service";
import { SafetyCheckController } from "./safety-check.controller";
import { ClassPortraitService } from "./class-portrait.service";
import { ClassPortraitController } from "./class-portrait.controller";
import { FailureArchiveService } from "./failure-archive.service";
import { FailureArchiveController } from "./failure-archive.controller";
import { MinorConsentService } from "./minor-consent.service";
import { ProjectLifecycleService } from "./project-lifecycle.service";
import { ProjectLifecycleController } from "./project-lifecycle.controller";
import { ParentFeedbackService } from "./parent-feedback.service";
import { ParentFeedbackController } from "./parent-feedback.controller";
import { MinorConsentController } from "./minor-consent.controller";
import { LabFloorPlanService } from "./lab-floor-plan.service";
import { LabFloorPlanController } from "./lab-floor-plan.controller";

@Module({
  imports: [UploadsModule],
  controllers: [V2Controller, V2ExtController, GrowthSuiteController, SafetyCheckController, ClassPortraitController, FailureArchiveController, MinorConsentController, ProjectLifecycleController, ParentFeedbackController, LabFloorPlanController],
  providers: [
    V2Service,
    V2ExtService,
    GrowthPipelineService,
    GrowthSuiteService,
    FunnelService,
    NotificationsRepository,
    SafetyCheckService,
    ClassPortraitService,
    FailureArchiveService,
    ProjectLifecycleService,
    MinorConsentService,
    ParentFeedbackService,
    LabFloorPlanService,
  ],
  exports: [V2Service, V2ExtService, GrowthPipelineService, GrowthSuiteService, FunnelService, SafetyCheckService, ClassPortraitService, FailureArchiveService, MinorConsentService, ProjectLifecycleService, ParentFeedbackService, LabFloorPlanService],
})
export class V2Module {}
