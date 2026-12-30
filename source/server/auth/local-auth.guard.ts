import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { LocalAuthService } from './local-auth.service';
import { LOCAL_AUTH_REQUIRED, LOCAL_AUTH_ROLES } from './local-auth.decorators';

@Injectable()
export class LocalAuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly auth: LocalAuthService) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const required = this.reflector.getAllAndOverride<boolean>(LOCAL_AUTH_REQUIRED, [context.getHandler(), context.getClass()]) ?? false;
    const roles = this.reflector.getAllAndOverride<string[]>(LOCAL_AUTH_ROLES, [context.getHandler(), context.getClass()]) ?? [];
    if (!required && roles.length === 0) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const user = this.auth.getUserFromRequestCookie(request.headers.cookie);
    if (!user) throw new UnauthorizedException('请先登录');
    request.userContext = {
      userId: user.userId,
      tenantId: 'local',
      appId: 'inventory-local',
      env: 'runtime',
      userName: user.userName,
      userNameEn: user.userName,
      userNameI18n: { zh_cn: user.userName, en_us: user.userName },
      roles: user.roles,
    };
    if (roles.length > 0 && !roles.some(role => user.roles.includes(role))) {
      throw new ForbiddenException('当前账号没有执行此操作的权限');
    }
    return true;
  }
}
