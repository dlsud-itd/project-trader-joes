import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';

const DEFAULT_PORT = 3000;
const DEFAULT_CORS_ORIGIN = 'http://localhost:4200';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Render puts one proxy in front of the API; trust it so request IPs are
  // the visitor's own, which sign-in rate limiting relies on.
  app.set('trust proxy', 1);

  app.setGlobalPrefix('api');
  app.enableCors({
    // Comma-separated list, e.g.
    // "http://localhost:4200,https://talentflow.appwrite.network"
    origin: (process.env.CORS_ORIGINS ?? DEFAULT_CORS_ORIGIN)
      .split(',')
      .map((origin: string) => origin.trim()),
    // So the Activity log download can tell when rows were left out.
    exposedHeaders: ['Content-Disposition', 'X-Rows-Left-Out'],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());

  // Interactive API docs at /api/docs, only where API_DOCS=true (e.g. on
  // your machine). Elsewhere they would list every route for anyone.
  if (process.env.API_DOCS === 'true') {
    const docs = new DocumentBuilder()
      .setTitle('TalentFlow API')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup(
      'api/docs',
      app,
      SwaggerModule.createDocument(app, docs),
    );
  }

  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? DEFAULT_PORT);
}
await bootstrap();
