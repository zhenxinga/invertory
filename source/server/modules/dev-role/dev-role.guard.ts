import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';

const DEV_ROLES = ['role_admin', 'role_operator', 'role_kefu', 'role_guest'];

@Injectable()
export class DevRoleGuard implements CanActivate {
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
        roles: DEV_ROLES,
      };
      return true;
    }

    if (!userContext.roles || (userContext.roles as string[]).length === 0) {
      userContext.roles = DEV_ROLES;
    }

    return true;
  }
}
