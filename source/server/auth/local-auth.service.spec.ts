import Database = require('better-sqlite3');
import { join } from 'node:path';
import { LocalAuthService } from './local-auth.service';
import { initializePersistenceSchema } from '../database/sqlite/sqlite.schema';
import { runSqliteMigrations } from '../database/sqlite/sqlite.migrations';

describe('LocalAuthService', () => {
  let business: Database.Database;
  let audit: Database.Database;
  let auth: LocalAuthService;
  const oldSecret = process.env.LOCAL_AUTH_SESSION_SECRET;

  beforeEach(async () => {
    process.env.LOCAL_AUTH_SESSION_SECRET = 'test-local-auth-secret';
    process.env.LOCAL_AUTH_ACCOUNT = 'admin';
    process.env.LOCAL_AUTH_PASSWORD = 'admin';
    business = new Database(':memory:');
    audit = new Database(':memory:');
    initializePersistenceSchema(business, audit);
    runSqliteMigrations(business, join(process.cwd(), 'server/database/sqlite/migrations'));
    auth = new LocalAuthService(business);
    await auth.onModuleInit();
  });

  afterEach(() => {
    business?.close();
    audit?.close();
    if (oldSecret === undefined) delete process.env.LOCAL_AUTH_SESSION_SECRET;
    else process.env.LOCAL_AUTH_SESSION_SECRET = oldSecret;
  });

  it('bootstraps only a hashed admin credential and restores a signed session', () => {
    const login = auth.login('admin', 'admin');
    expect(login.user.roles).toEqual(['role_admin']);
    expect(auth.getUserFromRequestCookie(login.cookie.split(';')[0])).toEqual(login.user);
    const row = business.prepare('SELECT password_salt, password_hash FROM local_user WHERE account = ?').get('admin') as { password_salt: string; password_hash: string };
    expect(row.password_hash).not.toBe('admin');
    expect(row.password_salt).not.toBe('');
    expect(() => auth.login('admin', 'wrong')).toThrow();
  });

  it('authenticates a real operator account and invalidates its session when disabled', () => {
    const operator = auth.createUser({ account: 'worker01', displayName: 'Warehouse Worker', password: 'operator-pass-1', role: 'role_operator' });
    const login = auth.login('worker01', 'operator-pass-1');
    expect(login.user.userId).toBe(operator.userId);
    expect(login.user.roles).toEqual(['role_operator']);
    expect(auth.getUserFromRequestCookie(login.cookie.split(';')[0])).toEqual(login.user);
    auth.updateUser(operator.userId, { enabled: false });
    expect(auth.getUserFromRequestCookie(login.cookie.split(';')[0])).toBeUndefined();
  });

  it('protects the final enabled administrator from demotion or disablement', () => {
    const admin = auth.listUsers().find(user => user.roles.includes('role_admin'))!;
    expect(() => auth.updateUser(admin.userId, { enabled: false })).toThrow();
    expect(() => auth.updateUser(admin.userId, { role: 'role_operator' })).toThrow();
  });
});
