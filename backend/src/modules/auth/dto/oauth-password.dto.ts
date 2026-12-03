import { IsString, IsNotEmpty, MaxLength } from 'class-validator';

export class OAuthPasswordDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password!: string;
}
