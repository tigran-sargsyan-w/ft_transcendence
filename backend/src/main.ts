import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { readTwoFactorKey } from './modules/auth/two-factor/two-factor-crypto.js';

async function bootstrap() {
  // The trusted Vault deployment must not start with an absent or invalid key.
  // Disposable database-only tests do not require Vault.
  if (process.env.DATABASE_URL_FILE !== undefined) readTwoFactorKey();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });

  configureApp(app);

  await app.listen(process.env.PORT ?? 3000);
}

await bootstrap();
