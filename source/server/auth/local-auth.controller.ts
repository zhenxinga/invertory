import { Controller, Get, Post, Patch, Body, Req, Res, Param } from '@nestjs/common';
import type { Request, Response } from 'express';
import { LocalAuthService } from './local-auth.service';
import { CanRole, NeedLogin } from './local-auth.decorators';

@Controller('api/local-auth')
export class LocalAuthController {
  constructor(private readonly auth: LocalAuthService) {}

  @Post('login')
  login(@Body() body: { account?: unknown; password?: unknown }, @Res({ passthrough: true }) response: Response) {
    const result = this.auth.login(body?.account, body?.password);
    response.setHeader('Set-Cookie', result.cookie);
    response.setHeader('Cache-Control', 'no-store, private, max-age=0');
    response.setHeader('Pragma', 'no-cache');
    return { user: result.user };
  }

  @Get('session')
  session(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store, private, max-age=0');
    response.setHeader('Pragma', 'no-cache');
    const user = this.auth.getUserFromRequestCookie(request.headers.cookie);
    return user ? { user } : { user: null };
  }

  @Post('logout')
  logout(@Res({ passthrough: true }) response: Response) {
    response.setHeader('Set-Cookie', this.auth.clearCookie());
    response.setHeader('Cache-Control', 'no-store, private, max-age=0');
    response.setHeader('Pragma', 'no-cache');
    return { success: true };
  }

  @CanRole(['role_admin'])
  @NeedLogin()
  @Get('users')
  users() { return this.auth.listUsers(); }

  @CanRole(['role_admin'])
  @NeedLogin()
  @Post('users')
  createUser(@Body() body: { account?: unknown; displayName?: unknown; password?: unknown; role?: unknown; email?: unknown }) {
    return this.auth.createUser(body || {});
  }

  @CanRole(['role_admin'])
  @NeedLogin()
  @Patch('users/:id')
  updateUser(@Param('id') id: string, @Body() body: { displayName?: unknown; role?: unknown; enabled?: unknown; email?: unknown }) {
    return this.auth.updateUser(id, body || {});
  }

  @CanRole(['role_admin'])
  @NeedLogin()
  @Post('users/:id/password')
  resetPassword(@Param('id') id: string, @Body() body: { password?: unknown }) {
    this.auth.resetPassword(id, body?.password);
    return { success: true };
  }
}
