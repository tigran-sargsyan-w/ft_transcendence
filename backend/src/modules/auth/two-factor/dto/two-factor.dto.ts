import { IsIn, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';

// ValidateIf permits omission, not null. Validation messages do not include
// the submitted password/code. Verification performs stricter code parsing.
export class TwoFactorSetupDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password?: string;
}

export class TwoFactorEnableDto {
  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;
}

export class TwoFactorVerifyDto {
  @IsIn(['totp', 'recovery'])
  method!: 'totp' | 'recovery';

  @IsString()
  @MinLength(1)
  @MaxLength(39)
  code!: string;
}

export class TwoFactorDisableDto extends TwoFactorVerifyDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password?: string;
}

export class TwoFactorRegenerateDto extends TwoFactorSetupDto {
  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;
}
