import { BadRequestException } from '@nestjs/common';

// details = { field: [messages] }.
export function validationError(details: Record<string, string[]>) {
  return new BadRequestException(
    { message: 'Request validation failed', details },
    { errorCode: 'VALIDATION_ERROR' },
  );
}
