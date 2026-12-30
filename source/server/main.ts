import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { __express as hbsExpressEngine } from 'hbs';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    abortOnError: process.env.NODE_ENV !== 'development',
  });
  const logger = new Logger('Bootstrap');
  const host = process.env.LOCAL_BIND_HOST || process.env.SERVER_HOST || '127.0.0.1';
  const port = Number(process.env.LOCAL_BIND_PORT || process.env.SERVER_PORT || '3000');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid LOCAL_BIND_PORT: ${process.env.LOCAL_BIND_PORT || process.env.SERVER_PORT}`);
  }

  app.enableShutdownHooks();

  const clientDirectory = resolve(process.env.LOCAL_CLIENT_DIR || join(process.cwd(), 'dist/client'));
  // Keep index.html on the Nest view route so HBS can inject the empty local platform context.
  app.useStaticAssets(clientDirectory, { index: false });
  app.setBaseViewsDir(clientDirectory);
  app.setViewEngine('html');
  app.engine('html', hbsExpressEngine);

  if (!existsSync(join(clientDirectory, 'index.html'))) {
    logger.warn(`Client build was not found at ${clientDirectory}; build the client before opening browser pages.`);
  }

  await app.listen(port, host);
  logger.log(`Local server running on http://${host}:${port}`);
  logger.log(`API endpoints ready at http://${host}:${port}/api`);
}

bootstrap();
