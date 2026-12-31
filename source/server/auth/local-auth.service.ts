import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { getLocalDataDirectory } from '../database/sqlite/sqlite.config';
import { LOCAL_SQLITE_CLIENT } from '../database/sqlite/tokens';

const SESSION_COOKIE = 'inventory_session';
const DEFAULT_OPERATOR_TTL_SECONDS = 8 * 60 * 60;
const DEFAULT_ADMIN_TTL_SECONDS = 15 * 60;
const ALLOWED_ROLES = new Set(['role_admin', 'role_operator']);

export interface LocalUser {
  userId: string;
  userName: string;
  roles: string[];
}

export interface LocalUserSummary extends LocalUser {
  account: string;
  enabled: boolean;
  email?: string;
  createdAt: string;
}

interface StoredUser {
  id: string;
  account: string;
  display_name: string;
  email?: string | null;
  password_salt: string;
  password_hash: string;
  role: string;
  enabled: number;
  auth_version: number;
  created_at: string;
}

interface SessionPayload extends LocalUser {
  expiresAt: number;
  authVersion: number;
}

@Injectable()
export class LocalAuthService implements OnModuleInit {
  private readonly configuredAdmin = process.env.LOCAL_AUTH_ACCOUNT?.trim() || 'admin';
  private readonly signingKey = this.loadSigningKey();

  constructor(@Inject(LOCAL_SQLITE_CLIENT) private readonly database: Database.Database) {}

  async onModuleInit(): Promise<void> {
    const existing = this.database.prepare('SELECT id FROM local_user WHERE account = ? COLLATE NOCASE').get(this.configuredAdmin);
    if (existing) return;
    const password = process.env.LOCAL_AUTH_PASSWORD;
    if (!password && process.env.NODE_ENV === 'production') {
      throw new Error('LOCAL_AUTH_PASSWORD must be configured before the first production startup.');
    }
    const credentials = this.hashPassword(password || 'admin');
    this.database.prepare(`INSERT INTO local_user
      (id, account, display_name, password_salt, password_hash, role, enabled)
      VALUES (?, ?, ?, ?, ?, 'role_admin', 1)`).run(
      randomUUID(), this.configuredAdmin, process.env.LOCAL_AUTH_USER_NAME?.trim() || '\u672c\u5730\u7ba1\u7406\u5458',
      credentials.salt, credentials.hash,
    );
  }

  get cookieName(): string { return SESSION_COOKIE; }

  login(account: unknown, password: unknown): { user: LocalUser; cookie: string } {
    if (typeof account !== 'string' || typeof password !== 'string') throw new UnauthorizedException('Invalid account or password.');
    const row = this.database.prepare('SELECT * FROM local_user WHERE account = ? COLLATE NOCASE AND enabled = 1').get(account.trim()) as StoredUser | undefined;
    if (!row || !this.passwordMatches(password, row.password_salt, row.password_hash)) {
      throw new UnauthorizedException('Invalid account or password.');
    }
    const user = this.toLocalUser(row);
    const ttl = this.sessionTtl(user);
    const payload: SessionPayload = { ...user, authVersion: row.auth_version, expiresAt: Math.floor(Date.now() / 1000) + ttl };
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return { user, cookie: this.cookie(`${encoded}.${this.sign(encoded)}`, ttl) };
  }

  getUserFromRequestCookie(cookieHeader?: string): LocalUser | undefined {
    const token = this.readCookie(cookieHeader, SESSION_COOKIE);
    if (!token) return undefined;
    const [encoded, signature, extra] = token.split('.');
    if (!encoded || !signature || extra !== undefined) return undefined;
    const expected = Buffer.from(this.sign(encoded));
    const supplied = Buffer.from(signature);
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return undefined;
    try {
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
      if (!payload.userId || !payload.expiresAt || payload.expiresAt <= Date.now() / 1000) return undefined;
      const row = this.database.prepare('SELECT * FROM local_user WHERE id = ? AND enabled = 1').get(payload.userId) as StoredUser | undefined;
      if (!row || row.auth_version !== payload.authVersion) return undefined;
      return this.toLocalUser(row);
    } catch {
      return undefined;
    }
  }

  listUsers(): LocalUserSummary[] {
    const rows = this.database.prepare('SELECT id, account, display_name, email, role, enabled, created_at FROM local_user ORDER BY account COLLATE NOCASE').all() as Array<Omit<StoredUser, 'password_salt' | 'password_hash' | 'auth_version'>>;
    return rows.map(row => ({ userId: row.id, userName: row.display_name, roles: [row.role], account: row.account, enabled: Boolean(row.enabled), email: row.email || undefined, createdAt: row.created_at }));
  }

  createUser(input: { account?: unknown; displayName?: unknown; password?: unknown; role?: unknown; email?: unknown }): LocalUserSummary {
    const account = typeof input.account === 'string' ? input.account.trim() : '';
    const displayName = typeof input.displayName === 'string' ? input.displayName.trim() : '';
    const password = typeof input.password === 'string' ? input.password : '';
    const role = typeof input.role === 'string' ? input.role : 'role_operator';
    const email = this.validateEmail(input.email);
    this.validateNewCredentials(account, displayName, password, role);
    const credentials = this.hashPassword(password);
    const id = randomUUID();
    try {
      this.database.prepare(`INSERT INTO local_user (id, account, display_name, password_salt, password_hash, role, email)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, account, displayName, credentials.salt, credentials.hash, role, email || null);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'SQLITE_CONSTRAINT_UNIQUE') throw new ConflictException('That account already exists.');
      throw error;
    }
    return this.listUsers().find(user => user.userId === id)!;
  }

  updateUser(id: string, input: { displayName?: unknown; role?: unknown; enabled?: unknown; email?: unknown }): LocalUserSummary {
    const current = this.database.prepare('SELECT * FROM local_user WHERE id = ?').get(id) as StoredUser | undefined;
    if (!current) throw new NotFoundException('User not found.');
    const displayName = input.displayName === undefined ? current.display_name : String(input.displayName).trim();
    const role = input.role === undefined ? current.role : String(input.role);
    const enabled = input.enabled === undefined ? Boolean(current.enabled) : input.enabled;
    const email = input.email === undefined ? current.email || '' : this.validateEmail(input.email);
    if (!displayName || displayName.length > 80 || !ALLOWED_ROLES.has(role) || typeof enabled !== 'boolean') throw new BadRequestException('Invalid user update.');
    if (current.role === 'role_admin' && current.enabled && (role !== 'role_admin' || !enabled)) {
      const admins = this.database.prepare("SELECT COUNT(*) AS count FROM local_user WHERE role = 'role_admin' AND enabled = 1").get() as { count: number };
      if (admins.count <= 1) throw new ConflictException('The last enabled administrator cannot be disabled or demoted.');
    }
    const authChanged = displayName !== current.display_name || role !== current.role || enabled !== Boolean(current.enabled);
    this.database.prepare(`UPDATE local_user SET display_name = ?, role = ?, enabled = ?, email = ?, auth_version = auth_version + ?,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(displayName, role, enabled ? 1 : 0, email || null, authChanged ? 1 : 0, id);
    return this.listUsers().find(user => user.userId === id)!;
  }

  resetPassword(id: string, password: unknown): void {
    if (typeof password !== 'string' || password.length < 8 || password.length > 256) throw new BadRequestException('Password must contain 8 to 256 characters.');
    const credentials = this.hashPassword(password);
    const result = this.database.prepare(`UPDATE local_user SET password_salt = ?, password_hash = ?, auth_version = auth_version + 1,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(credentials.salt, credentials.hash, id);
    if (result.changes === 0) throw new NotFoundException('User not found.');
  }

  clearCookie(): string { return this.cookie('', 0); }

  private validateNewCredentials(account: string, displayName: string, password: string, role: string): void {
    if (!/^[a-zA-Z0-9._-]{2,64}$/.test(account)) throw new BadRequestException('Account must be 2 to 64 letters, numbers, dots, underscores, or hyphens.');
    if (!displayName || displayName.length > 80) throw new BadRequestException('Display name is required and must be at most 80 characters.');
    if (password.length < 8 || password.length > 256) throw new BadRequestException('Password must contain 8 to 256 characters.');
    if (!ALLOWED_ROLES.has(role)) throw new BadRequestException('Role must be role_operator or role_admin.');
  }

  private validateEmail(value: unknown): string {
    const email = typeof value === 'string' ? value.trim() : '';
    if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      throw new BadRequestException('请输入有效的操作员邮箱地址。');
    }
    return email;
  }

  private toLocalUser(row: StoredUser): LocalUser {
    return { userId: row.id, userName: row.display_name, roles: [row.role] };
  }

  private hashPassword(password: string): { salt: string; hash: string } {
    const salt = randomBytes(16).toString('base64url');
    return { salt, hash: scryptSync(password, salt, 32).toString('base64url') };
  }

  private passwordMatches(password: string, salt: string, expectedHash: string): boolean {
    const expected = Buffer.from(expectedHash, 'base64url');
    const supplied = scryptSync(password, salt, expected.length);
    return expected.length === supplied.length && timingSafeEqual(expected, supplied);
  }

  private sessionTtl(user: LocalUser): number {
    const variable = user.roles.includes('role_admin') ? 'LOCAL_AUTH_ADMIN_TTL_SECONDS' : 'LOCAL_AUTH_SESSION_TTL_SECONDS';
    const fallback = user.roles.includes('role_admin') ? DEFAULT_ADMIN_TTL_SECONDS : DEFAULT_OPERATOR_TTL_SECONDS;
    const configured = Number(process.env[variable]);
    return Number.isSafeInteger(configured) && configured >= 60 ? Math.min(configured, 24 * 60 * 60) : fallback;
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
    return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
  }

  private readCookie(header: string | undefined, name: string): string | undefined {
    if (!header) return undefined;
    for (const pair of header.split(';')) {
      const separator = pair.indexOf('=');
      if (separator < 0 || pair.slice(0, separator).trim() !== name) continue;
      try { return decodeURIComponent(pair.slice(separator + 1).trim()); } catch { return undefined; }
    }
    return undefined;
  }
}
