import { Controller, Get, Post, Body, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { LocalAuthService } from './local-auth.service';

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
}
