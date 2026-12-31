import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import { FastifyReply } from 'fastify';
import { ConfigService } from '@nestjs/config';
import { Public } from '../../common/decorators/auth.decorators';
import {
  ForbiddenError,
  NotFoundError,
  ValidationDomainError,
} from '../../common/errors/domain.errors';
import type { AppConfig } from '../../config/app.config';

@ApiTags('Storage')
@Controller('storage')
export class StorageController {
  constructor(private readonly configService: ConfigService) {}

  @Public()
  @Get('signed')
  @ApiOperation({ summary: 'Serve local private storage object via short-lived HMAC signed URL' })
  async downloadSignedLocalObject(
    @Query('bucket') bucket: string,
    @Query('key') key: string,
    @Query('exp') exp: string,
    @Query('sig') sig: string,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    if (!bucket || !key || !exp || !sig) {
      throw new ValidationDomainError('Missing signed URL parameters');
    }
    const expNum = Number(exp);
    if (!Number.isFinite(expNum) || Math.floor(Date.now() / 1000) > expNum) {
      throw new ForbiddenError('Signed URL has expired');
    }

    const sigSecret = process.env.SUPABASE_JWT_SECRET || 'caregrid-local-storage-signing';
    const expectedSig = crypto
      .createHmac('sha256', sigSecret)
      .update(`${bucket}:${key}:${expNum}`)
      .digest('hex');

    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      throw new ForbiddenError('Invalid signed URL signature');
    }

    const cfg = this.configService.get<AppConfig['storage']>('app.storage');
    const baseDir = path.resolve(process.cwd(), cfg?.localDir || '.local-storage', bucket);
    const targetPath = path.resolve(baseDir, key);
    if (!targetPath.startsWith(baseDir)) {
      throw new ValidationDomainError('Invalid storage path');
    }

    try {
      const content = await fs.readFile(targetPath);
      void reply.header('Cache-Control', 'private, no-store');
      void reply.send(content);
    } catch {
      throw new NotFoundError('Stored object', key);
    }
  }
}
