import { IsOptional, IsString, MinLength } from "class-validator";

export class LoginDto {
  @IsString()
  principal!: string;

  @IsString()
  @MinLength(6)
  password!: string;

  @IsOptional()
  @IsString()
  device_id?: string;
}

export class ChangePasswordDto {
  @IsString()
  old_password!: string;

  @IsString()
  @MinLength(6)
  new_password!: string;
}
