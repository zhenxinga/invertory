import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getLocalDataDirectory } from '../database/sqlite/sqlite.config';

const SESSION_COOKIE = 'inventory_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const ALLOWED_ROLES = new Set(['role_admin', 'role_operator', 'role_kefu', 'role_guest']);

export interface LocalUser {
  userId: string;
  userName: string;
  roles: string[];
}

interface SessionPayload extends LocalUser {
  expiresAt: number;
}

@Injectable()
export class LocalAuthService {
  private readonly account = process.env.LOCAL_AUTH_ACCOUNT?.trim() || 'admin';
  private readonly password = this.readPassword();
  private readonly roles = this.readRoles();
  private readonly signingKey = this.loadSigningKey();

  get cookieName(): string { return SESSION_COOKIE; }
  get loginDisabled(): boolean { return process.env.NODE_ENV !== 'production' && process.env.LOCAL_AUTH_DISABLED === 'true'; }

  login(account: unknown, password: unknown): { user: LocalUser; cookie: string } {
    if (typeof account !== 'string' || typeof password !== 'string' || !this.credentialsMatch(account, password)) {
      throw new UnauthorizedException('账号或密码错误');
    }

    const user = this.createLocalUser();
    const payload: SessionPayload = { ...user, expiresAt: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS };
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = this.sign(encoded);
    return { user, cookie: this.cookie(`${encoded}.${signature}`, SESSION_TTL_SECONDS) };
  }

  getUserFromRequestCookie(cookieHeader?: string): LocalUser | undefined {
    if (this.loginDisabled) return this.createLocalUser();
    const token = this.readCookie(cookieHeader, SESSION_COOKIE);
    if (!token) return undefined;
    const [encoded, signature, extra] = token.split('.');
    if (!encoded || !signature || extra !== undefined) return undefined;
    const expected = Buffer.from(this.sign(encoded));
    const supplied = Buffer.from(signature);
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return undefined;
    try {
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
      if (!payload.userId || !payload.userName || !Array.isArray(payload.roles) || payload.expiresAt <= Date.now() / 1000) return undefined;
      return { userId: payload.userId, userName: payload.userName, roles: payload.roles.filter(role => ALLOWED_ROLES.has(role)) };
    } catch {
      return undefined;
    }
  }

  clearCookie(): string { return this.cookie('', 0); }

  private createLocalUser(): LocalUser {
    return {
      userId: this.account,
      userName: process.env.LOCAL_AUTH_USER_NAME?.trim() || '本地管理员',
      roles: [...this.roles],
    };
  }

  private readPassword(): string {
    const configured = process.env.LOCAL_AUTH_PASSWORD;
    if (configured) return configured;
    if (process.env.NODE_ENV === 'production') {
      throw new Error('LOCAL_AUTH_PASSWORD must be configured before starting the production application.');
    }
    return 'admin';
  }

  private readRoles(): string[] {
    const requested = (process.env.LOCAL_AUTH_ROLES || 'role_admin,role_operator,role_kefu,role_guest')
      .split(',').map(role => role.trim()).filter(role => ALLOWED_ROLES.has(role));
    if (requested.length === 0) throw new Error('LOCAL_AUTH_ROLES must contain at least one supported role.');
    return [...new Set(requested)];
  }

  private credentialsMatch(account: string, password: string): boolean {
    const accountBytes = Buffer.from(account);
    const expectedAccount = Buffer.from(this.account);
    if (accountBytes.length !== expectedAccount.length || !timingSafeEqual(accountBytes, expectedAccount)) return false;
    const salt = `inventory-local-auth:${this.account}`;
    const expected = scryptSync(this.password, salt, 32);
    const supplied = scryptSync(password, salt, 32);
    return timingSafeEqual(expected, supplied);
  }

  private loadSigningKey(): Buffer {
    const configured = process.env.LOCAL_AUTH_SESSION_SECRET;
    if (configured) return createHmac('sha256', 'inventory-local-auth-config').update(configured).digest();
    const keyPath = join(getLocalDataDirectory(), 'auth-session.key');
    try {
      if (existsSync(keyPath)) return readFileSync(keyPath);
      const key = randomBytes(32);
      let fd: number | undefined;
      try {
        fd = openSync(keyPath, 'wx', 0o600);
        writeFileSync(fd, key);
        return key;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        return readFileSync(keyPath);
      } finally {
        if (fd !== undefined) closeSync(fd);
      }
    } catch (error) {
      throw new Error(`Could not load the local authentication signing key: ${(error as Error).message}`);
    }
  }

  private sign(value: string): string {
    return createHmac('sha256', this.signingKey).update(value).digest('base64url');
  }

  private cookie(value: string, maxAge: number): string {
    const secure = process.env.LOCAL_AUTH_COOKIE_SECURE === 'true' ? '; Secure' : '';
    return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
  }

  private readCookie(header: string | undefined, name: string): string | undefined {
    if (!header) return undefined;
    for (const pair of header.split(';')) {
      const separator = pair.indexOf('=');
      if (separator < 0 || pair.slice(0, separator).trim() !== name) continue;
      try {
        return decodeURIComponent(pair.slice(separator + 1).trim());
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
}
