import { APP_FILTER } from '@nestjs/core';
import { Module, NestModule, MiddlewareConsumer } from '@nestjs/common';
import { PlatformModule } from '@lark-apaas/fullstack-nestjs-core';

import { GlobalExceptionFilter } from './common/filters/exception.filter';
import { DevRoleModule } from './modules/dev-role/dev-role.module';
import { ViewModule } from './modules/view/view.module';
import { FileModule } from './modules/file/file.module';
import { InboundModule } from './modules/inbound/inbound.module';
import { OutboundModule } from './modules/outbound/outbound.module';
import { ProductModule } from './modules/product/product.module';
import { OrderNumberModule } from './modules/order-number/order-number.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { AlertModule } from './modules/alert/alert.module';
import { EmailModule } from './modules/email/email.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { WarehouseModule } from './modules/warehouse/warehouse.module';
import { SystemConfigModule } from './modules/system_config/system_config.module';
import { NotificationModule } from './modules/notification/notification.module';
import { StocktakeModule } from './modules/stocktake/stocktake.module';
import { GroupAlertModule } from './modules/alert/group-alert.module';

@Module({
  imports: [
    // ⚠️ DevRoleModule 必须在 PlatformModule 之前导入，确保守卫在 AuthZPaasGuard 之前执行
    DevRoleModule,
    // 平台 Module，提供平台能力
    PlatformModule.forRoot(),
    // ====== @route-section: business-modules START ======
    // Place all business modules here.Do NOT add fallback modules here.
    OrderNumberModule,
    FileModule,
    ProductModule,
    InboundModule,
    OutboundModule,
    DashboardModule,
    AlertModule,
    EmailModule,
    AnalyticsModule,
    WarehouseModule,
    SystemConfigModule,
    NotificationModule,
    StocktakeModule,
    GroupAlertModule,
    // ====== @route-section: business-modules END ======

    // ⚠️ @route-order: last
    // ViewModule is the fallback route module, must be registered last.
    ViewModule,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
  ],
})
export class AppModule {}
