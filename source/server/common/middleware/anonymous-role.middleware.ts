import { Injectable, CanActivate, ExecutionContext, Logger } from '@nestjs/common';

const DEVELOPMENT_ROLES = ['role_admin', 'role_operator', 'role_kefu', 'role_guest'];

@Injectable()
export class DevRoleGuard implements CanActivate {
  private readonly logger = new Logger(DevRoleGuard.name);

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const userContext = request.userContext;

    if (!userContext) {
      request.userContext = {
        userId: 'anonymous_user',
        tenantId: 'anonymous_tenant',
        appId: 'anonymous_app',
        env: 'runtime' as const,
        userName: '访客用户',
        userNameEn: 'Anonymous User',
        userNameI18n: { zh_cn: '访客用户', en_us: 'Anonymous User' },
        roles: DEVELOPMENT_ROLES,
      };
      this.logger.log('匿名用户，分配开发角色');
      return true;
    }

    if (!userContext.roles || (userContext.roles as string[]).length === 0) {
      userContext.roles = DEVELOPMENT_ROLES;
      this.logger.log(`用户 ${userContext.userId} 无角色，补充分配开发角色`);
    }

    return true;
  }
}
