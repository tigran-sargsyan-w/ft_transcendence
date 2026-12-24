import { ValidationPipe } from '@nestjs/common';
import { validationError } from './validation-error.js';

// Also bound to the body of the commands of the realtime gateway.
export function createValidationPipe() {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    // Limit: flat DTOs only, a nested field is listed with no messages.
    exceptionFactory: (errors) =>
      validationError(
        Object.fromEntries(
          errors.map((e) => [e.property, Object.values(e.constraints ?? {})]),
        ),
      ),
  });
}
