import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import fastifyMultipart from '@fastify/multipart';
import { AppModule } from './app.module';
import type { AppConfig } from './config/app.config';

export async function createConfiguredApp(): Promise<NestFastifyApplication> {
  const bodyLimit = Number(process.env.REQUEST_BODY_LIMIT_BYTES || 10485760);
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      bodyLimit,
      logger: process.env.NODE_ENV !== 'test',
    }),
  );

  const configService = app.get(ConfigService);
  const cfg = configService.get<AppConfig>('app');

  const registerPlugin = app.register.bind(app) as (
    plugin: unknown,
    opts?: Record<string, unknown>,
  ) => Promise<unknown>;

  await registerPlugin(fastifyHelmet, {
    contentSecurityPolicy: cfg?.nodeEnv === 'production' ? undefined : false,
  });

  await registerPlugin(fastifyCors, {
    origin: cfg?.corsOrigins ?? ['http://localhost:3000'],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  await registerPlugin(fastifyMultipart, {
    limits: {
      fileSize: cfg?.storage.maxUploadBytes ?? 10485760,
      files: 5,
    },
  });

  app.setGlobalPrefix(cfg?.apiPrefix || 'api/v1');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  if (cfg?.enableSwagger ?? true) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('CareGrid Pharmacy ERP API')
      .setDescription(
        'Production modular-monolith backend API for CareGrid hybrid online pharmacy & operations ERP (Bangladesh). Currency: BDT.',
      )
      .setVersion('1.0.0')
      .addBearerAuth()
      .addApiKey({ type: 'apiKey', name: 'Idempotency-Key', in: 'header' }, 'Idempotency-Key')
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }

  return app;
}

async function bootstrap(): Promise<void> {
  const app = await createConfiguredApp();
  const configService = app.get(ConfigService);
  const port = configService.get<number>('app.port') ?? 3000;
  const host = configService.get<string>('app.host') ?? '0.0.0.0';
  await app.listen(port, host);
}

if (require.main === module) {
  void bootstrap();
}
