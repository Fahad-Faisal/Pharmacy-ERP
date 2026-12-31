import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { createConfiguredApp } from '../src/main';

async function exportOpenApi(): Promise<void> {
  process.env.SKIP_DB_CONNECT_ON_BOOT = 'true';
  process.env.ENABLE_OUTBOX_WORKER = 'false';

  const app = await createConfiguredApp();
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
  const outPath = path.resolve(process.cwd(), 'openapi.generated.json');
  fs.writeFileSync(outPath, JSON.stringify(document, null, 2));
  console.log(
    `Exported OpenAPI spec (${Object.keys(document.paths || {}).length} paths) to ${outPath}`,
  );
  await app.close();
}

exportOpenApi().catch((err) => {
  console.error('Failed to export OpenAPI spec:', err);
  process.exit(1);
});
