import { Global, Module } from '@nestjs/common';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';

export const connection = postgres('postgres://demo:inventory_local@127.0.0.1:56437/inventory', {fetch_types:false});
export const DRIZZLE_DATABASE = Symbol('local database');
export const NeedLogin = () => () => {};
export const CanRole = NeedLogin;
export const Automation = NeedLogin;
export const BindTrigger = NeedLogin;
@Global()
@Module({})
export class PlatformModule {
  static forRoot() {
    return {module: PlatformModule, providers: [{provide: DRIZZLE_DATABASE, useValue: drizzle(connection)}], exports: [DRIZZLE_DATABASE]};
  }
}
export async function configureApp(app) {
  await require('./seed').initialize(connection);
  const express = require('express');
  const server = app.getHttpAdapter().getInstance();
  const demoAccount = (process.env.LOCAL_DEMO_ACCOUNT || process.env.LOCAL_DEMO_EMAIL || 'admin').toLowerCase();
  const demoPassword = process.env.LOCAL_DEMO_PASSWORD || 'admin';
  const passwordHash = scryptSync(demoPassword, 'inventory-local-demo-v1', 64);
  const sessionSecret = process.env.LOCAL_DEMO_SESSION_SECRET || randomBytes(32).toString('hex');
  const sign = payload => createHmac('sha256', sessionSecret).update(payload).digest('base64url');
  const readSession = req => {
    const cookie = (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith('inventory_demo_session='));
    if (!cookie) return null;
    const value = decodeURIComponent(cookie.slice('inventory_demo_session='.length));
    const separator = value.lastIndexOf('.');
    if (separator < 1) return null;
    const payload = value.slice(0, separator);
    const provided = Buffer.from(value.slice(separator + 1));
    const expected = Buffer.from(sign(payload));
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;
    try {
      const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      return session.exp > Date.now() ? session : null;
    } catch { return null; }
  };
  server.use(express.json());
  server.post('/api/local-auth/login', (req, res) => {
    const account = String(req.body?.account || req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const candidate = scryptSync(password, 'inventory-local-demo-v1', 64);
    if (account !== demoAccount || !timingSafeEqual(candidate, passwordHash)) {
      return res.status(401).json({ message: '邮箱或密码不正确' });
    }
    const payload = Buffer.from(JSON.stringify({ account: demoAccount, exp: Date.now() + 8 * 60 * 60 * 1000 })).toString('base64url');
    res.setHeader('Set-Cookie', `inventory_demo_session=${encodeURIComponent(`${payload}.${sign(payload)}`)}; HttpOnly; Path=/; SameSite=Strict; Max-Age=28800`);
    return res.json({ user: { account: demoAccount, name: '演示管理员', roles: ['role_admin', 'role_operator'] } });
  });
  server.get('/api/local-auth/session', (req, res) => {
    const session = readSession(req);
    if (!session) return res.status(401).json({ message: '请先登录' });
    return res.json({ user: { account: session.account, name: '演示管理员', roles: ['role_admin', 'role_operator'] } });
  });
  server.post('/api/local-auth/logout', (_req, res) => {
    res.setHeader('Set-Cookie', 'inventory_demo_session=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0');
    return res.json({ success: true });
  });
  server.use('/api', (req, res, next) => {
    const session = readSession(req);
    if (!session) return res.status(401).json({ message: '登录已失效，请重新登录' });
    req.userContext = { userId: 'local_admin', userName: '演示管理员', roles: ['role_admin', 'role_operator'], tenantId: 'local', appId: 'inventory', env: 'runtime' };
    next();
  });
  app.useStaticAssets(require('node:path').resolve('dist'));
  server.use((req,res,next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/') && req.accepts('html')) {
      return res.sendFile(require('node:path').resolve('dist/index.html'));
    }
    next();
  });
}
