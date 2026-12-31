import { FormEvent, useEffect, useState } from 'react';
import axios from 'axios';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';

interface UserRow {
  userId: string;
  userName: string;
  account: string;
  roles: string[];
  enabled: boolean;
  email?: string;
  createdAt: string;
}

interface Props { open: boolean; onClose: () => void; }

export default function LocalUserManagementDialog({ open, onClose }: Props) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [account, setAccount] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'role_operator' | 'role_admin'>('role_operator');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [resetFor, setResetFor] = useState('');
  const [resetPassword, setResetPassword] = useState('');

  const reload = async () => {
    const { data } = await axiosForBackend.get<UserRow[]>('/api/local-auth/users', { withCredentials: true });
    setUsers(data);
    setEmails(Object.fromEntries(data.map(user => [user.userId, user.email || ''])));
  };

  useEffect(() => {
    if (!open) return;
    setError('');
    void reload().catch(cause => {
      const status = axios.isAxiosError(cause) ? cause.response?.status : undefined;
      setError(status === 401 ? '管理员会话已失效，请重新登录后再管理用户。' : status === 403 ? '当前登录账号不是管理员，无法管理本机用户。' : '读取本机用户失败，请检查服务连接后重试。');
    });
  }, [open]);

  const createUser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      await axiosForBackend.post('/api/local-auth/users', { account, displayName, password, role, email }, { withCredentials: true });
      setAccount(''); setDisplayName(''); setPassword(''); setRole('role_operator'); setEmail('');
      await reload();
    } catch (cause) {
      const body = axios.isAxiosError(cause) ? cause.response?.data as { message?: string } | undefined : undefined;
      setError(body?.message || '创建用户失败。');
    } finally { setBusy(false); }
  };

  const resetUserPassword = async (userId: string) => {
    setError('');
    try {
      await axiosForBackend.post(`/api/local-auth/users/${encodeURIComponent(userId)}/password`, { password: resetPassword }, { withCredentials: true });
      setResetFor(''); setResetPassword('');
    } catch (cause) {
      const body = axios.isAxiosError(cause) ? cause.response?.data as { message?: string } | undefined : undefined;
      setError(body?.message || 'Password reset failed.');
    }
  };

  const toggleUser = async (user: UserRow) => {
    setError('');
    try {
      await axiosForBackend.patch(`/api/local-auth/users/${encodeURIComponent(user.userId)}`, { enabled: !user.enabled }, { withCredentials: true });
      await reload();
    } catch (cause) {
      const body = axios.isAxiosError(cause) ? cause.response?.data as { message?: string } | undefined : undefined;
      setError(body?.message || '更新用户失败。');
    }
  };

  const saveEmail = async (user: UserRow) => {
    setError('');
    try {
      await axiosForBackend.patch(`/api/local-auth/users/${encodeURIComponent(user.userId)}`, { email: emails[user.userId] || '' }, { withCredentials: true });
      await reload();
    } catch (cause) {
      const body = axios.isAxiosError(cause) ? cause.response?.data as { message?: string } | undefined : undefined;
      setError(body?.message || '保存操作员邮箱失败。');
    }
  };

  if (!open) return null;
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="local-users-title" className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-background p-6 shadow-xl">
      <div className="mb-4 flex items-start justify-between gap-4"><div><h2 id="local-users-title" className="text-lg font-semibold">本机用户与权限</h2><p className="text-sm text-muted-foreground">操作员切换必须输入对应账号密码；角色由后端账号记录决定。</p></div><button type="button" onClick={onClose} className="rounded-md border px-3 py-1.5 text-sm">关闭</button></div>
      <form onSubmit={createUser} className="mb-5 grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
        <input value={account} onChange={event => setAccount(event.target.value)} required minLength={2} maxLength={64} placeholder="登录账号" className="rounded-md border bg-background px-3 py-2 text-sm" />
        <input value={displayName} onChange={event => setDisplayName(event.target.value)} required maxLength={80} placeholder="操作员姓名" className="rounded-md border bg-background px-3 py-2 text-sm" />
        <input type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="操作员邮箱（用于待补全提醒）" className="rounded-md border bg-background px-3 py-2 text-sm" />
        <input type="password" value={password} onChange={event => setPassword(event.target.value)} required minLength={8} maxLength={256} autoComplete="new-password" placeholder="初始密码（至少 8 位）" className="rounded-md border bg-background px-3 py-2 text-sm" />
        <div className="flex gap-2"><select value={role} onChange={event => setRole(event.target.value as typeof role)} className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2 text-sm"><option value="role_operator">操作员</option><option value="role_admin">管理员</option></select><button disabled={busy} className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground">创建账号</button></div>
      </form>
      {error && <p role="alert" className="mb-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
      <div className="space-y-2">{users.map(user => <div key={user.userId} className="rounded-lg border px-3 py-2">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0"><div className="truncate text-sm font-medium">{user.userName} <span className="font-normal text-muted-foreground">({user.account})</span></div><div className="text-xs text-muted-foreground">{user.roles.includes('role_admin') ? '管理员' : '操作员'} · {user.enabled ? '启用' : '已停用'}</div></div>
          <div className="flex shrink-0 gap-2"><button type="button" onClick={() => { setResetFor(resetFor === user.userId ? '' : user.userId); setResetPassword(''); }} className="rounded-md border px-3 py-1.5 text-xs">重置密码</button><button type="button" onClick={() => void toggleUser(user)} className="rounded-md border px-3 py-1.5 text-xs">{user.enabled ? '停用' : '启用'}</button></div>
        </div>
        {resetFor === user.userId && <form className="mt-2 flex gap-2" onSubmit={event => { event.preventDefault(); void resetUserPassword(user.userId); }}><input type="password" required minLength={8} maxLength={256} autoComplete="new-password" value={resetPassword} onChange={event => setResetPassword(event.target.value)} placeholder="新密码，至少 8 位" className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1 text-xs" /><button className="rounded-md bg-primary px-2 py-1 text-xs text-primary-foreground">保存</button></form>}
        <div className="mt-2 flex gap-2"><input type="email" value={emails[user.userId] || ''} onChange={event => setEmails(current => ({ ...current, [user.userId]: event.target.value }))} placeholder="操作员邮箱（提醒收件地址）" className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1 text-xs" /><button type="button" onClick={() => void saveEmail(user)} className="rounded-md border px-2 py-1 text-xs">保存邮箱</button></div>
      </div>)}</div>
    </section>
  </div>;
}
