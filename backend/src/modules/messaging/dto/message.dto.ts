import { Transform } from 'class-transformer';
import { IsInt, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

export class SendMessageDto {
  @IsUUID()
  clientMessageId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  @Matches(/\S/u, { message: 'content must not be blank' })
  @Matches(/^[^\0\uD800-\uDFFF]*$/u, { message: 'content must be valid Unicode without NUL' })
  content!: string;
}

export class MessagePageDto {
  @Transform(({ value }) =>
    typeof value === 'string' && /^[1-9]\d*$/.test(value)
      ? Number(value)
      : value,
  )
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 50;

  @ValidateIf((_object, value) => value !== undefined)
  @IsUUID()
  before?: string;
}
