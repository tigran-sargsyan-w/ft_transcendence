import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import {
  ApiExceptionFilter,
  ResponseEnvelopeInterceptor,
} from './shared/api-envelope.js';
import { createValidationPipe } from './shared/validation/validation-pipe.js';

// The app must be created with { bodyParser: false }: only JSON bodies are
// parsed, so a cross-site HTML form cannot post a usable body (ADR 0002).
export function configureApp(app: NestExpressApplication) {
  // One proxy in front (Nginx): req.ip is the client address it appends to
  // X-Forwarded-For, so the login limit counts each client (ADR 0002).
  // No other way in may let a client pick that address: port 3000 is
  // published on loopback only, and the Vite proxy appends it too (`xfwd`).
  app.set('trust proxy', 1);
  app.useBodyParser('json');
  app.use(cookieParser());

  app.setGlobalPrefix('api/v1');

  app.useGlobalInterceptors(new ResponseEnvelopeInterceptor());
  app.useGlobalFilters(new ApiExceptionFilter());

  app.useGlobalPipes(createValidationPipe());
}
