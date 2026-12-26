import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { jwtSecret } from "../../common/config/env";
import { jwtExpiresInSeconds } from "../../common/utils/duration";
import { ClassesModule } from "../classes/classes.module";
import { AuthController } from "./auth.controller";
import { AuthRepository } from "./auth.repository";
import { AuthService } from "./auth.service";
import { WxService } from "./wx.service";

@Module({
  imports: [
    JwtModule.register({
      secret: jwtSecret(),
      signOptions: { expiresIn: jwtExpiresInSeconds() },
    }),
    // 改密时要校验「老师选了哪些班」，班级归属的口径在 ClassesModule 里。
    ClassesModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, AuthRepository, WxService],
  exports: [JwtModule, AuthService],
})
export class AuthModule {}
