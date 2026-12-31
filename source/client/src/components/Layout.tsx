import { FormEvent, useEffect, useState } from 'react';
import { Outlet, useLocation, Link } from 'react-router-dom';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  SidebarInset,
} from '@/components/ui/sidebar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  LayoutDashboard,
  Package,
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  BarChart3,
  User,
  LogOut,
  LogIn,
  Users,
  ChevronUp,
  Settings,
  Warehouse,
  ClipboardCheck,
} from 'lucide-react';
import axios from 'axios';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import { useLocalUserProfile } from '@/hooks/useLocalUserProfile';
import LocalUserManagementDialog from './LocalUserManagementDialog';

const navItems = [
  { path: '/stocktake', label: '库存盘点', icon: ClipboardCheck },
  { path: '/', label: '库存总览', icon: LayoutDashboard },
  { path: '/products', label: '货品管理', icon: Package },
  { path: '/inbound', label: '入库管理', icon: ArrowDownLeft },
  { path: '/returns', label: '归还管理', icon: ArrowDownLeft },
  { path: '/outbound', label: '出库管理', icon: ArrowUpRight },
  { path: '/outbound/pending', label: '出库待补全', icon: ClipboardCheck },
  { path: '/alerts', label: '预警中心', icon: Bell },
  { path: '/analytics', label: '数据统计', icon: BarChart3 },
];

const systemNavItems = [
  { path: '/settings/warehouses', label: '分仓管理', icon: Warehouse },
  { path: '/settings/threshold', label: '预警配置', icon: Settings },
];

const LayoutContent = () => {
  const { pathname } = useLocation();
  const userInfo = useLocalUserProfile();
  const [authOpen, setAuthOpen] = useState(false);
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [userAdminOpen, setUserAdminOpen] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  useEffect(() => {
    const requireIdentity = () => { window.dispatchEvent(new Event('local-auth-changed')); setAuthError('\u8bf7\u5148\u9a8c\u8bc1\u64cd\u4f5c\u5458\u8eab\u4efd\uff0c\u539f\u4e1a\u52a1\u8868\u5355\u4fdd\u7559\u5728\u5f53\u524d\u9875\u9762\u3002\u9a8c\u8bc1\u540e\u8bf7\u624b\u52a8\u91cd\u8bd5\u64cd\u4f5c\u3002'); setAuthOpen(true); };
    window.addEventListener('local-auth-required', requireIdentity);
    return () => window.removeEventListener('local-auth-required', requireIdentity);
  }, []);

  const handleLogout = async () => {
    await axiosForBackend.post('/api/local-auth/logout', {}, { withCredentials: true });
    window.dispatchEvent(new Event('local-auth-changed'));
  };

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setAuthBusy(true); setAuthError('');
    try {
      await axiosForBackend.post('/api/local-auth/login', { account, password }, { withCredentials: true });
      const { data } = await axiosForBackend.get<{ user: unknown }>('/api/local-auth/session', { withCredentials: true, headers: { 'Cache-Control': 'no-cache' } });
      if (!data.user) throw new Error('\u767b\u5f55\u8bf7\u6c42\u6210\u529f\uff0c\u4f46\u6d4f\u89c8\u5668\u6ca1\u6709\u4fdd\u5b58\u672c\u673a\u4f1a\u8bdd\u3002\u8bf7\u68c0\u67e5\u5f53\u524d\u9875\u9762\u5730\u5740\u548c Cookie \u8bbe\u7f6e\u3002');
      window.dispatchEvent(new Event('local-auth-changed'));
      setPassword(''); setAuthOpen(false);
    } catch (error) {
      const response = axios.isAxiosError(error) ? error.response?.data as { message?: string; error?: { message?: string } } | undefined : undefined;
      setAuthError(response?.error?.message || response?.message || (error instanceof Error ? error.message : '\u8ba4\u8bc1\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5\u3002'));
    } finally { setAuthBusy(false); }
  };

  return (
    <>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" asChild>
                <Link to="/">
                  <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                    <Package className="size-4" />
                  </div>
                  <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                    <span className="truncate font-semibold">信息技术部库存管理系统</span>
                    <span className="truncate text-xs text-muted-foreground">智能仓储系统</span>
                  </div>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {navItems.map((item) => (
                  <SidebarMenuItem key={item.path}>
                    <SidebarMenuButton asChild isActive={pathname === item.path}>
                      <Link to={item.path}>
                        <item.icon className="size-4" />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>

          <SidebarGroup>
            <SidebarGroupLabel>系统设置</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {systemNavItems.map((item) => (
                  <SidebarMenuItem key={item.path}>
                    <SidebarMenuButton
                      asChild
                      isActive={pathname === item.path}
                    >
                      <Link to={item.path}>
                        <item.icon className="size-4" />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <SidebarMenuButton>
                    <User className="size-4" />
                    <div className="grid min-w-0 flex-1 text-left leading-tight"><span className="truncate text-sm">{userInfo.name}</span><span className="text-xs text-muted-foreground">{userInfo.roles.includes('role_admin') ? '???' : userInfo.roles.includes('role_operator') ? '???' : '???'}</span></div>
                    <ChevronUp className="ml-auto size-4" />
                  </SidebarMenuButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" className="w-[--radix-popper-anchor-width]">
                  {!userInfo.id ? <DropdownMenuItem onClick={() => { setAuthError(''); setAuthOpen(true); }}>
                    <LogIn className="mr-2 size-4" /><span>身份验证</span>
                  </DropdownMenuItem> : <DropdownMenuItem onClick={() => { setAuthError(''); setAuthOpen(true); }}>
                    <User className="mr-2 size-4" /><span>重新验证身份</span>
                  </DropdownMenuItem>}
                  {userInfo.id && <DropdownMenuItem onClick={handleLogout}>
                    <LogOut className="mr-2 size-4" />
                    <span>退出登录</span>
                  </DropdownMenuItem>}
                  {userInfo.roles.includes('role_admin') && <DropdownMenuItem onClick={() => setUserAdminOpen(true)}>
                    <Users className="mr-2 size-4" /><span>本机用户与权限</span>
                  </DropdownMenuItem>}
                </DropdownMenuContent>
              </DropdownMenu>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>

      <SidebarInset className="min-w-0 max-w-full overflow-x-hidden">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4 md:px-6">
          <SidebarTrigger />
          <span className="text-base font-semibold md:hidden">库存管理</span>
        </header>
        <div className="w-full min-w-0 max-w-full p-4 md:p-6 lg:p-8">
          <Outlet />
        </div>
        {authOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setAuthOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="local-auth-title" className="w-full max-w-sm rounded-xl bg-background p-6 shadow-xl">
            <h2 id="local-auth-title" className="mb-1 text-lg font-semibold">{userInfo.id ? '管理员重新验证' : '身份验证'}</h2>
            <p className="mb-4 text-sm text-muted-foreground">认证信息由本机后端验证，未认证状态不能提交库存变更。</p>
            <form onSubmit={handleLogin} className="space-y-3">
              <input autoComplete="username" value={account} onChange={event => setAccount(event.target.value)} required placeholder="账号" className="w-full rounded-md border bg-background px-3 py-2" />
              <input autoComplete="current-password" type="password" value={password} onChange={event => setPassword(event.target.value)} required placeholder="密码" className="w-full rounded-md border bg-background px-3 py-2" />
              {authError && <p role="alert" className="text-sm text-destructive">{authError}</p>}
              <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setAuthOpen(false)} className="rounded-md border px-3 py-2 text-sm">取消</button><button disabled={authBusy} className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground">{authBusy ? '验证中…' : '验证身份'}</button></div>
            </form>
          </section>
        </div>}
        <LocalUserManagementDialog open={userAdminOpen} onClose={() => setUserAdminOpen(false)} />
      </SidebarInset>
    </>
  );
};

const Layout = () => {
  return (
    <SidebarProvider>
      <LayoutContent />
    </SidebarProvider>
  );
};

export default Layout;
