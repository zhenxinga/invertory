import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Warehouse, Plus, Search, Pencil, Trash2, Building2, MapPin, Phone, User, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { getWarehouses, createWarehouse, updateWarehouse, deleteWarehouse, getEmailConfig, createEmailConfig, updateEmailConfig, testEmailConfig, sendEmail } from '@/api';
import type { EmailConfig, Warehouse as IWarehouse } from '@shared/api.interface';
import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import { useLocalUserProfile } from '@/hooks/useLocalUserProfile';

const WarehouseSettingsPage: React.FC = () => {
  const currentUser = useLocalUserProfile();
  const isAdmin = currentUser.roles.includes('role_admin');
  const [outboundUsers, setOutboundUsers] = useState<Array<{ userId: string; userName: string; account: string; enabled: boolean; email?: string; roles: string[] }>>([]);
  const [outboundEmails, setOutboundEmails] = useState<Record<string, string>>({});
  const [savingEmail, setSavingEmail] = useState('');
  const [smtpConfigId, setSmtpConfigId] = useState('');
  const [smtpHost, setSmtpHost] = useState('smtp.qq.com');
  const [smtpPort, setSmtpPort] = useState(465);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [smtpFromName, setSmtpFromName] = useState('库存管理系统');
  const [smtpFromEmail, setSmtpFromEmail] = useState('');
  const [smtpEnabled, setSmtpEnabled] = useState(true);
  const [smtpSsl, setSmtpSsl] = useState(true);
  const [smtpTestTo, setSmtpTestTo] = useState('');
  const [smtpBusy, setSmtpBusy] = useState(false);
  const [warehouses, setWarehouses] = useState<IWarehouse[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [editingWarehouse, setEditingWarehouse] = useState<IWarehouse | null>(null);
  const [deletingWarehouse, setDeletingWarehouse] = useState<IWarehouse | null>(null);

  const [formData, setFormData] = useState({
    name: '',
    code: '',
    address: '',
    manager: '',
    phone: '',
    remark: '',
  });

  const loadWarehouses = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getWarehouses({ page: 1, pageSize: 100 });
      setWarehouses(res.items);
    } catch (error) {
      logger.error('加载仓库列表失败', error);
      toast.error('加载仓库列表失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWarehouses();
  }, [loadWarehouses]);

  useEffect(() => {
    if (!isAdmin) return;
    axiosForBackend.get<typeof outboundUsers>('/api/local-auth/users', { withCredentials: true }).then(({ data }) => {
      setOutboundUsers(data.filter(user => user.enabled));
      setOutboundEmails(Object.fromEntries(data.map(user => [user.userId, user.email || ''])));
    }).catch(error => logger.error('加载出库提醒人员失败', error));
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    getEmailConfig().then((config: EmailConfig | null) => {
      if (!config) return;
      setSmtpConfigId(config.id);
      setSmtpHost(config.smtpHost);
      setSmtpPort(config.smtpPort);
      setSmtpUser(config.smtpUser);
      setSmtpFromName(config.fromName || '库存管理系统');
      setSmtpFromEmail(config.fromEmail || config.smtpUser);
      setSmtpEnabled(config.isEnabled);
      setSmtpSsl(config.isSsl);
    }).catch(error => logger.error('读取 SMTP 配置失败', error));
  }, [isAdmin]);

  const saveOutboundEmail = async (userId: string) => {
    setSavingEmail(userId);
    try {
      await axiosForBackend.patch(`/api/local-auth/users/${encodeURIComponent(userId)}`, { email: outboundEmails[userId] || '' }, { withCredentials: true });
      toast.success('出库提醒邮箱已保存');
    } catch (error) {
      toast.error('保存出库提醒邮箱失败，请确认管理员身份和邮箱格式');
    } finally { setSavingEmail(''); }
  };

  const saveSmtpConfig = async () => {
    if (!smtpHost.trim() || !smtpPort || !smtpUser.trim() || (!smtpConfigId && !smtpPass)) {
      toast.error('请填写 SMTP 服务器、端口、发件账号和授权码');
      return;
    }
    setSmtpBusy(true);
    try {
      const values = { smtpHost: smtpHost.trim(), smtpPort, smtpUser: smtpUser.trim(), ...(smtpPass ? { smtpPass } : {}), fromName: smtpFromName.trim(), fromEmail: smtpFromEmail.trim() || smtpUser.trim(), isEnabled: smtpEnabled, isSsl: smtpSsl };
      const config = smtpConfigId ? await updateEmailConfig(values) : await createEmailConfig({ ...values, smtpPass });
      setSmtpConfigId(config.id);
      setSmtpPass('');
      toast.success('SMTP 配置已保存');
    } catch (error) {
      toast.error('SMTP 配置保存失败，请检查管理员会话和填写内容');
    } finally { setSmtpBusy(false); }
  };

  const testSmtpConnection = async () => {
    setSmtpBusy(true);
    try {
      const result = await testEmailConfig();
      result.success ? toast.success(result.message) : toast.error(result.message);
    } catch { toast.error('SMTP 连接测试失败'); }
    finally { setSmtpBusy(false); }
  };

  const sendSmtpTest = async () => {
    if (!smtpTestTo.trim()) { toast.error('请填写测试收件邮箱'); return; }
    setSmtpBusy(true);
    try {
      await sendEmail({ to: smtpTestTo.trim(), subject: '库存管理系统邮件发送测试', content: '这是一封库存管理系统 SMTP 测试邮件。收到此邮件表示发件配置可正常投递。' });
      toast.success('测试邮件已提交，请检查收件箱和垃圾邮件');
    } catch { toast.error('测试邮件发送失败，请先保存并验证 SMTP 配置'); }
    finally { setSmtpBusy(false); }
  };

  const handleOpenAdd = () => {
    setEditingWarehouse(null);
    setFormData({
      name: '',
      code: '',
      address: '',
      manager: '',
      phone: '',
      remark: '',
    });
    setIsDialogOpen(true);
  };

  const handleOpenEdit = (warehouse: IWarehouse) => {
    setEditingWarehouse(warehouse);
    setFormData({
      name: warehouse.name,
      code: warehouse.code,
      address: warehouse.address || '',
      manager: warehouse.manager || '',
      phone: warehouse.phone || '',
      remark: warehouse.remark || '',
    });
    setIsDialogOpen(true);
  };

  const handleOpenDelete = (warehouse: IWarehouse) => {
    setDeletingWarehouse(warehouse);
    setIsDeleteDialogOpen(true);
  };

  const handleSubmit = async () => {
    if (!formData.name || !formData.code) {
      toast.error('请填写仓库名称和编码');
      return;
    }

    try {
      if (editingWarehouse) {
        await updateWarehouse(editingWarehouse.id, formData);
        toast.success('仓库信息已更新');
      } else {
        await createWarehouse({
          ...formData,
          isDefault: warehouses.length === 0,
        });
        toast.success('仓库添加成功');
      }
      await loadWarehouses();
      setIsDialogOpen(false);
    } catch (error) {
      logger.error(editingWarehouse ? '更新仓库失败' : '创建仓库失败', error);
      toast.error(editingWarehouse ? '更新失败' : '创建失败');
    }
  };

  const handleDelete = async () => {
    if (deletingWarehouse) {
      try {
        await deleteWarehouse(deletingWarehouse.id);
        toast.success('仓库已删除');
        await loadWarehouses();
      } catch (error) {
        logger.error('删除仓库失败', error);
        toast.error('删除失败');
      } finally {
        setIsDeleteDialogOpen(false);
        setDeletingWarehouse(null);
      }
    }
  };

  const filteredWarehouses = warehouses.filter(w =>
    w.name.toLowerCase().includes(searchKeyword.toLowerCase()) ||
    w.code.toLowerCase().includes(searchKeyword.toLowerCase()) ||
    (w.address && w.address.toLowerCase().includes(searchKeyword.toLowerCase())) ||
    (w.manager && w.manager.toLowerCase().includes(searchKeyword.toLowerCase()))
  );

  return (
    <>
      <div className="w-full space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out">
        <section className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <Warehouse className="w-6 h-6 text-primary" />
              分仓管理
            </h1>
            <p className="text-sm text-muted-foreground mt-1">管理货品资产台账中的库房区域信息</p>
          </div>
          <p className="text-sm text-muted-foreground">仓库区域自动来自货品管理中的“仓库区域”字段</p>
        </section>

        {isAdmin && <section aria-labelledby="outbound-reminder-owners"><Card className="shadow-sm"><CardHeader><CardTitle id="outbound-reminder-owners" className="text-lg">出库提醒负责人邮箱</CardTitle><p className="text-sm text-muted-foreground">每天 17:00 有待补全出库记录时，会提醒对应操作员；管理员账号也可作为提醒负责人。人员变动后可直接在这里修改邮箱。</p></CardHeader><CardContent className="space-y-3">{outboundUsers.length === 0 ? <p className="text-sm text-muted-foreground">暂无启用的本机账号。</p> : outboundUsers.map(user => <div key={user.userId} className="grid gap-2 rounded-md border p-3 sm:grid-cols-[minmax(160px,1fr)_minmax(220px,2fr)_auto] sm:items-center"><div><div className="font-medium">{user.userName} <span className="text-xs font-normal text-muted-foreground">{user.roles.includes('role_admin') ? '管理员' : '操作员'}</span></div><div className="text-xs text-muted-foreground">{user.account}</div></div><Input type="email" value={outboundEmails[user.userId] || ''} onChange={event => setOutboundEmails(current => ({ ...current, [user.userId]: event.target.value }))} placeholder="负责人邮箱" aria-label={`${user.userName} 的出库提醒邮箱`} /><Button variant="outline" disabled={savingEmail === user.userId} onClick={() => void saveOutboundEmail(user.userId)}>{savingEmail === user.userId ? '保存中…' : '保存邮箱'}</Button></div>)}</CardContent></Card></section>}

        {isAdmin && <section aria-labelledby="smtp-mail-settings"><Card className="shadow-sm"><CardHeader><CardTitle id="smtp-mail-settings" className="text-lg">邮件发送服务器（SMTP）</CardTitle><p className="text-sm text-muted-foreground">在页面填写发件邮箱配置。QQ 邮箱可用 smtp.qq.com、465、SSL；密码填写邮箱生成的授权码。更换邮箱服务时可修改服务器和账号。</p></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2"><div><Label htmlFor="smtp-host">SMTP 服务器</Label><Input id="smtp-host" value={smtpHost} onChange={event => setSmtpHost(event.target.value)} placeholder="smtp.qq.com" /></div><div><Label htmlFor="smtp-port">端口</Label><Input id="smtp-port" type="number" min={1} max={65535} value={smtpPort} onChange={event => setSmtpPort(Number(event.target.value))} /></div><div><Label htmlFor="smtp-user">发件邮箱账号</Label><Input id="smtp-user" type="email" value={smtpUser} onChange={event => setSmtpUser(event.target.value)} placeholder="完整邮箱地址" /></div><div><Label htmlFor="smtp-pass">邮箱授权码</Label><Input id="smtp-pass" type="password" autoComplete="new-password" value={smtpPass} onChange={event => setSmtpPass(event.target.value)} placeholder={smtpConfigId ? '已配置；留空表示不更换' : '请输入授权码'} /></div><div><Label htmlFor="smtp-from-name">发件人名称</Label><Input id="smtp-from-name" value={smtpFromName} onChange={event => setSmtpFromName(event.target.value)} /></div><div><Label htmlFor="smtp-from-email">发件人邮箱</Label><Input id="smtp-from-email" type="email" value={smtpFromEmail} onChange={event => setSmtpFromEmail(event.target.value)} placeholder="默认使用发件账号" /></div><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={smtpSsl} onChange={event => setSmtpSsl(event.target.checked)} />启用 SSL</label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={smtpEnabled} onChange={event => setSmtpEnabled(event.target.checked)} />启用系统邮件</label><div className="flex flex-wrap gap-2 sm:col-span-2"><Button onClick={() => void saveSmtpConfig()} disabled={smtpBusy}>{smtpBusy ? '处理中…' : '保存 SMTP 配置'}</Button><Button variant="outline" onClick={() => void testSmtpConnection()} disabled={smtpBusy || !smtpConfigId}>测试 SMTP 连接</Button></div><div className="flex flex-wrap gap-2 border-t pt-3 sm:col-span-2"><Input type="email" value={smtpTestTo} onChange={event => setSmtpTestTo(event.target.value)} placeholder="测试收件邮箱" /><Button variant="outline" onClick={() => void sendSmtpTest()} disabled={smtpBusy || !smtpConfigId}>发送测试邮件</Button></div></CardContent></Card></section>}

        <section className="w-full">
          <Card className="shadow-sm">
            <CardHeader className="pb-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <CardTitle className="text-lg font-semibold flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-muted-foreground" />
                  库房区域列表
                  <Badge variant="secondary" className="ml-2">
                    {warehouses.length} 个
                  </Badge>
                </CardTitle>
                <div className="relative w-full sm:w-72">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    placeholder="搜索库房区域、编码、地址..."
                    value={searchKeyword}
                    onChange={(e) => setSearchKeyword(e.target.value)}
                    className="pl-9"
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50">
                      <TableHead className="font-medium">区域编码</TableHead>
                      <TableHead className="font-medium">库房区域</TableHead>
                      <TableHead className="font-medium">地址</TableHead>
                      <TableHead className="font-medium">负责人</TableHead>
                      <TableHead className="font-medium">联系电话</TableHead>
                      <TableHead className="font-medium">备注</TableHead>
                      <TableHead className="font-medium text-right">操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                          <div className="flex items-center justify-center gap-2">
                            <Loader2 className="w-4 h-4 animate-spin" />
                            加载中...
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : filteredWarehouses.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                          暂无仓库数据
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredWarehouses.map((warehouse) => (
                        <TableRow key={warehouse.id} className="hover:bg-muted/30">
                          <TableCell className="font-mono text-sm">{warehouse.code}</TableCell>
                          <TableCell className="font-medium">{warehouse.name}</TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1 text-sm text-muted-foreground">
                              <MapPin className="w-3 h-3" />
                              {warehouse.address || '-'}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1 text-sm">
                              <User className="w-3 h-3 text-muted-foreground" />
                              {warehouse.manager || '-'}
                            </div>
                          </TableCell>
                          <TableCell>
                            {warehouse.phone ? (
                              <div className="flex items-center gap-1 text-sm">
                                <Phone className="w-3 h-3 text-muted-foreground" />
                                {warehouse.phone}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">-</span>
                            )}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground max-w-xs truncate">
                            {warehouse.remark || '-'}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-2">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleOpenEdit(warehouse)}
                              >
                                <Pencil className="w-4 h-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-destructive hover:text-destructive"
                                onClick={() => handleOpenDelete(warehouse)}
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </section>

        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Warehouse className="w-5 h-5 text-primary" />
                编辑库房区域信息
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 pt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="warehouse-code">
                    区域编码 <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="warehouse-code"
                    placeholder="如：WH-001"
                    value={formData.code}
                    onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="warehouse-name">
                    库房区域
                  </Label>
                    <Input
                    id="warehouse-name"
                    placeholder="如：主仓库"
                    value={formData.name}
                      disabled
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="warehouse-address">仓库地址</Label>
                <Input
                  id="warehouse-address"
                  placeholder="请输入详细地址"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="warehouse-manager">负责人</Label>
                  <Input
                    id="warehouse-manager"
                    placeholder="负责人姓名"
                    value={formData.manager}
                    onChange={(e) => setFormData({ ...formData, manager: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="warehouse-phone">联系电话</Label>
                  <Input
                    id="warehouse-phone"
                    placeholder="联系电话"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="warehouse-remark">备注</Label>
                <Input
                  id="warehouse-remark"
                  placeholder="备注信息（可选）"
                  value={formData.remark}
                  onChange={(e) => setFormData({ ...formData, remark: e.target.value })}
                />
              </div>
            </div>
            <DialogFooter className="pt-4">
              <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
                取消
              </Button>
              <Button onClick={handleSubmit} className="bg-primary text-primary-foreground hover:bg-primary/90">
                {editingWarehouse ? '保存修改' : '确认添加'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-destructive">
                <Trash2 className="w-5 h-5" />
                确认删除
              </DialogTitle>
              <DialogDescription>
                您确定要删除仓库 <strong>{deletingWarehouse?.name}</strong> 吗？
                此操作不可撤销。
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="pt-4">
              <Button variant="outline" onClick={() => setIsDeleteDialogOpen(false)}>
                取消
              </Button>
              <Button variant="destructive" onClick={handleDelete}>
                确认删除
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </>
  );
};

export default WarehouseSettingsPage;
