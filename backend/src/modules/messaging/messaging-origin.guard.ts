import { BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';

// Keep the same-origin JSON API boundary. Non-browser clients may omit
// browser metadata; explicit untrusted browser metadata is always rejected.
@Injectable()
export class MessagingOriginGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    const { origin, 'sec-fetch-site': site } = request.headers;
    if ((origin !== undefined && origin !== process.env.APP_ORIGIN) ||
        (site !== undefined && site !== 'same-origin' && site !== 'none')) {
      throw new ForbiddenException('Untrusted request origin', { errorCode: 'INVALID_ORIGIN' });
    }
    if (!request.is('application/json')) {
      throw new BadRequestException('Expected application/json');
    }
    return true;
  }
}
