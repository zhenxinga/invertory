import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { LocalAuthController } from './local-auth.controller';
import { LocalAuthGuard } from './local-auth.guard';
import { LocalAuthService } from './local-auth.service';

@Global()
@Module({
  controllers: [LocalAuthController],
  providers: [LocalAuthService, { provide: APP_GUARD, useClass: LocalAuthGuard }],
  exports: [LocalAuthService],
})
export class LocalAuthModule {}
