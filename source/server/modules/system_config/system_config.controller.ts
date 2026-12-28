import {
  Controller,
  Get,
  Post,
  Body,
} from '@nestjs/common';
import { NeedLogin, CanRole } from '@lark-apaas/fullstack-nestjs-core';
import { SystemConfigService } from './system_config.service';
import type {
  SellableDaysThresholdConfig,
  UpdateThresholdConfigRequest,
} from '@shared/api.interface';

@Controller('api/system-config')
export class SystemConfigController {
  constructor(private readonly systemConfigService: SystemConfigService) {}

  /**
   * 获取可售天数预警阈值配置
   */
  @NeedLogin()
  @Get('threshold')
  async getThresholdConfig(): Promise<SellableDaysThresholdConfig> {
    return this.systemConfigService.getThresholdConfig();
  }

  /**
   * 更新可售天数预警阈值配置（仅管理员）
   */
  @CanRole(['role_admin'])
  @NeedLogin()
  @Post('threshold')
  async updateThresholdConfig(
    @Body() data: UpdateThresholdConfigRequest,
  ): Promise<SellableDaysThresholdConfig> {
    return this.systemConfigService.updateThresholdConfig(data);
  }
}
