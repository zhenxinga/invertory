import React, { FormEvent, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import axios from 'axios';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const LoginPage: React.FC = () => {
  const location = useLocation();
  const next = new URLSearchParams(location.search).get('next');
  const returnPath = next?.startsWith('/') && !next.startsWith('//') ? next : '/';
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    axiosForBackend.get<{ user: unknown }>('/api/local-auth/session', { withCredentials: true, headers: { 'Cache-Control': 'no-cache' } })
      .then(({ data }) => { if (data.user) window.location.replace(returnPath); })
      .catch(() => undefined)
      .finally(() => setCheckingSession(false));
  }, [returnPath]);

  async function signIn(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      await axiosForBackend.post('/api/local-auth/login', { account, password }, { withCredentials: true });
      const { data } = await axiosForBackend.get<{ user: unknown }>('/api/local-auth/session', { withCredentials: true, headers: { 'Cache-Control': 'no-cache' } });
      if (!data.user) {
        setError('登录请求成功，但本机登录会话没有建立。请刷新页面后重试。');
        return;
      }
      window.location.replace(returnPath);
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        if (error.response?.status === 401) {
          setError('账号或密码错误，请检查后重试。');
        } else {
          const body = error.response?.data as { error?: { message?: string }; message?: string } | undefined;
          setError(body?.error?.message || body?.message || '登录失败，请确认本地服务正在运行后重试。');
        }
      } else {
        setError('登录失败，请确认本地服务正在运行后重试。');
      }
    } finally { setBusy(false); }
  }

  if (checkingSession) return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">正在打开库存管理系统…</div>;

  return <main className="flex min-h-screen items-stretch justify-center bg-gradient-to-br from-[#dce5f8] via-[#edf3fc] to-[#d8e1f4] text-slate-900">
    <section className="flex w-full max-w-md flex-col items-center bg-white/45 px-8 py-10 shadow-sm sm:px-12">
      <div className="mb-12 mt-2 flex size-24 items-center justify-center rounded-full bg-[#414b8c]" aria-hidden="true">
        <svg viewBox="0 0 72 72" className="size-16 fill-white"><circle cx="20" cy="22" r="12"/><circle cx="52" cy="22" r="12"/><circle cx="36" cy="50" r="12"/><path d="M28 27h16l-8 14z"/></svg>
      </div>
      <h1 className="mb-2 text-xl font-semibold">库存管理系统</h1>
      <p className="mb-8 text-sm text-slate-500">使用本地账号登录</p>
      <form onSubmit={signIn} className="w-full space-y-5">
        <label className="block rounded-2xl bg-white px-4 py-3 shadow-sm"><span className="mb-1 block text-sm font-medium">账号</span><Input autoComplete="username" type="text" required value={account} onChange={e => setAccount(e.target.value)} placeholder="输入账号" className="h-8 border-0 px-0 shadow-none focus-visible:ring-0" /></label>
        <label className="block rounded-2xl bg-white px-4 py-3 shadow-sm"><span className="mb-1 block text-sm font-medium">密码</span><Input autoComplete="current-password" type="password" required value={password} onChange={e => setPassword(e.target.value)} placeholder="输入密码" className="h-8 border-0 px-0 shadow-none focus-visible:ring-0" /></label>
        {error && <p role="alert" aria-live="assertive" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <Button type="submit" disabled={busy} className="h-11 w-full rounded-full bg-[#414b8c] font-semibold text-white hover:bg-[#333d7d]">{busy ? '正在登录…' : '登录'}</Button>
      </form>
      <p className="mt-7 text-center text-xs leading-5 text-slate-500">账号由本机应用配置</p>
    </section>
  </main>;
};

export default LoginPage;
