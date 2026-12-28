import React, { FormEvent, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { getDataloom } from '@lark-apaas/client-toolkit/dataloom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

declare global { interface Window { __LOCAL_DEMO_AUTH__?: boolean } }

const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const localMode = window.__LOCAL_DEMO_AUTH__ === true;
  const next = new URLSearchParams(location.search).get('next');
  const returnPath = next?.startsWith('/') && !next.startsWith('//') ? next : '/';
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!localMode) return;
    axios.get('/api/local-auth/session').then(() => navigate(returnPath, { replace: true })).catch(() => undefined);
  }, [localMode, navigate, returnPath]);

  async function signIn(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      if (localMode) {
        await axios.post('/api/local-auth/login', { account, password });
        navigate(returnPath, { replace: true });
      } else {
        const client = await getDataloom();
        await client.service.session.redirectToLogin({ returnUrl: window.location.origin + returnPath });
      }
    } catch (e: any) {
      setError(e.response?.data?.message || (localMode ? '邮箱或密码不正确，请重试。' : '暂时无法连接统一身份认证，请稍后再试。'));
    } finally { setBusy(false); }
  }

  return <main className="flex min-h-screen items-stretch justify-center bg-gradient-to-br from-[#dce5f8] via-[#edf3fc] to-[#d8e1f4] text-slate-900">
    <section className="flex w-full max-w-md flex-col items-center bg-white/45 px-8 py-10 shadow-sm sm:px-12">
      <div className="mb-12 mt-2 flex size-24 items-center justify-center rounded-full bg-[#414b8c]" aria-hidden="true">
        <svg viewBox="0 0 72 72" className="size-16 fill-white"><circle cx="20" cy="22" r="12"/><circle cx="52" cy="22" r="12"/><circle cx="36" cy="50" r="12"/><path d="M28 27h16l-8 14z"/></svg>
      </div>
      <h1 className="mb-2 text-xl font-semibold">库存管理系统</h1>
      <p className="mb-8 text-sm text-slate-500">{localMode ? '使用本地演示账号登录' : '使用组织账号安全登录'}</p>
      <form onSubmit={signIn} className="w-full space-y-5">
        {localMode && <>
          <label className="block rounded-2xl bg-white px-4 py-3 shadow-sm"><span className="mb-1 block text-sm font-medium">账号</span><Input autoComplete="username" type="text" required value={account} onChange={e => setAccount(e.target.value)} placeholder="输入账号" className="h-8 border-0 px-0 shadow-none focus-visible:ring-0" /></label>
          <label className="block rounded-2xl bg-white px-4 py-3 shadow-sm"><span className="mb-1 block text-sm font-medium">密码</span><Input autoComplete="current-password" type="password" required value={password} onChange={e => setPassword(e.target.value)} placeholder="输入密码" className="h-8 border-0 px-0 shadow-none focus-visible:ring-0" /></label>
        </>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <Button type="submit" disabled={busy} className="h-11 w-full rounded-full bg-[#414b8c] font-semibold text-white hover:bg-[#333d7d]">{busy ? '正在登录…' : localMode ? '登录' : '通过组织 SSO 登录'}</Button>
      </form>
      <p className="mt-7 text-center text-xs leading-5 text-slate-500">{localMode ? '本地演示环境 · 账号信息见 local-demo/README.md' : '登录由组织统一身份认证提供'}</p>
    </section>
  </main>;
};

export default LoginPage;
