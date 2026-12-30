import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { LocalAuthController } from './local-auth.controller';
import { LocalAuthGuard } from './local-auth.guard';
import { LocalAuthService } from './local-auth.service';
import { LocalSQLiteModule } from '../database/sqlite/sqlite.module';

@Global()
@Module({
  imports: [LocalSQLiteModule],
  controllers: [LocalAuthController],
  providers: [LocalAuthService, { provide: APP_GUARD, useClass: LocalAuthGuard }],
  exports: [LocalAuthService],
})
export class LocalAuthModule {}
