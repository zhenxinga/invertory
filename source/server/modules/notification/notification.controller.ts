import {
  Controller,
  Get,
  Post,
  Body,
  Req,
} from '@nestjs/common';
import { NeedLogin, CanRole } from '../../auth/local-auth.decorators';
import type { Request } from 'express';
import { NotificationService } from './notification.service';
import type {
  UpdateNotificationSettingsRequest,
  MigrateLocalStorageRequest,
} from '@shared/api.interface';

@Controller('api/notifications')
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @CanRole(['role_admin'])
  @NeedLogin()
  @Get('settings')
  async getSettings(@Req() req: Request) {
    const { userId } = req.userContext;
    const settings = await this.notificationService.getSettings(userId);
    return settings;
  }

  @CanRole(['role_admin'])
  @NeedLogin()
  @Post('settings')
  async updateSettings(
    @Req() req: Request,
    @Body() data: UpdateNotificationSettingsRequest,
  ) {
    const { userId } = req.userContext;
    return this.notificationService.updateSettings(userId, data);
  }

  @CanRole(['role_admin'])
  @NeedLogin()
  @Post('migrate')
  async migrateLocalStorage(
    @Req() req: Request,
    @Body() data: MigrateLocalStorageRequest,
  ) {
    const { userId } = req.userContext;
    await this.notificationService.migrateLocalStorage(userId, data);
    return { success: true };
  }
}
