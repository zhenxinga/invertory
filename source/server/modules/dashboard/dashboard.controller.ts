import { Controller, Get } from '@nestjs/common';
import { NeedLogin } from '@lark-apaas/fullstack-nestjs-core';
import { DashboardService } from './dashboard.service';

@Controller('api/dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @NeedLogin()
  @Get('statistics')
  async getStatistics() {
    return this.dashboardService.getStatistics();
  }

  @NeedLogin()
  @Get('alerts')
  async getAlerts() {
    return this.dashboardService.getAlerts();
  }
}
