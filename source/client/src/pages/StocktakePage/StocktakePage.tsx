
import React, { useEffect, useRef, useState } from 'react';

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle
} from '@/components/ui/card';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';

import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';

import {
  Check,
  ChevronsUpDown,
  ClipboardCheck,
  Plus,
  RefreshCw
} from 'lucide-react';

import { toast } from 'sonner';

import {
  getStocktake,
  getStocktakes,
  createStocktake,
  updateStocktakeItem,
  approveStocktake,
  cancelStocktake,
  submitStocktake,
  confirmStocktake,
  getWarehouses,
  type Stocktake
} from '@/api';

import type { Warehouse } from '@shared/api.interface';

import {
  Popover,
  PopoverContent,
  PopoverTrigger
} from '@/components/ui/popover';

import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command';

import { cn } from '@/lib/utils';

import { useCurrentUserProfile } from
  '@lark-apaas/client-toolkit/hooks/useCurrentUserProfile';

// 状态名称
const labels: Record<string, string> = {
  counting: '盘点中',
  pending_confirm: '待经办人确认',
  pending_review: '待负责人审核',
  completed: '已入账',
  cancelled: '已取消',
  draft: '草稿'
};

export default function StocktakePage() {

  const currentUser = useCurrentUserProfile();

  // ==============================
  // 状态管理
  // ==============================

  const [rows, setRows] = useState<Stocktake[]>([]);

  const [current, setCurrent] = useState<Stocktake | null>(null);

  const [createOpen, setCreateOpen] = useState(false);

  const [warehouse, setWarehouse] = useState('');

  const [remark, setRemark] = useState('');

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);

  // 实盘数量
  const [actual, setActual] = useState<Record<string, string>>({});

  // 差异原因
  const [reason, setReason] = useState<Record<string, string>>({});

  // 未保存状态
  const [dirty, setDirty] = useState<Record<string, boolean>>({});

  // 保存状态
  const [saving, setSaving] = useState(false);

  // 防止重复保存
  const savingRef = useRef(false);

  // 保存期间保留最新输入值
  const actualRef = useRef(actual);
  const reasonRef = useRef(reason);

  actualRef.current = actual;
  reasonRef.current = reason;

  // ==============================
  // 加载盘点单列表
  // ==============================

  const load = async () => {
    try {
      const data = await getStocktakes();
      setRows(data);
    } catch (e: any) {
      toast.error(
        `加载盘点单失败：${
          e?.response?.data?.message ||
          e?.message ||
          '接口不可用'
        }`
      );
    }
  };

  // ==============================
  // 初始化
  // ==============================

  useEffect(() => {
    void load();

    getWarehouses({
      page: 1,
      pageSize: 200
    })
      .then(x => setWarehouses(x.items))
      .catch(() => undefined);
  }, []);

  // ==============================
  // 加载盘点详情
  // ==============================

  const open = async (id: string) => {
    try {
      const data = await getStocktake(id);

      setCurrent(data);

      setDirty({});

      setActual(
        Object.fromEntries(
          (data.items || [])
            .filter(i => i.actualQuantity != null)
            .map(i => [
              i.id,
              String(i.actualQuantity)
            ])
        )
      );

      setReason(
        Object.fromEntries(
          (data.items || []).map(i => [
            i.id,
            i.reason || ''
          ])
        )
      );

    } catch (e: any) {
      toast.error(
        e?.response?.data?.message ||
        e?.message ||
        '加载明细失败'
      );
    }
  };

  // ==============================
  // 创建盘点单
  // ==============================

  const create = async () => {

    if (!warehouse.trim()) {
      toast.error('请选择或输入仓库');
      return;
    }

    try {

      const operatorId = currentUser?.id || 'local_admin';

      await createStocktake({
        warehouse,
        remark,
        operatorId,
        reviewerId: 'admin'
      });

      toast.success('盘点单已创建，库存已锁定');

      setCreateOpen(false);

      setWarehouse('');

      setRemark('');

      await load();

    } catch (e: any) {

      toast.error(
        e?.response?.data?.message ||
        e?.message ||
        '创建失败'
      );

    }
  };

  // ==============================
  // 获取未保存项目
  // ==============================

  const getDirtyIds = () => {
    return Object.keys(dirty).filter(
      id => dirty[id]
    );
  };

  // ==============================
  // 批量保存
  // ==============================

  const saveAll = async (showMessage = true) => {

    if (!current) return false;

    if (savingRef.current) return false;

    const stocktakeId = current.id;

    const dirtyIds = getDirtyIds();

    if (dirtyIds.length === 0) {
      return true;
    }

    // 保存当前输入快照
    const actualSnapshot = { ...actual };

    const reasonSnapshot = { ...reason };

    // 校验数量
    for (const itemId of dirtyIds) {

      const value = actualSnapshot[itemId];

      if (value === undefined || value.trim() === '') {

        toast.error('请先填写实盘数量');

        return false;
      }

      const number = Number(value);

      if (
        !Number.isInteger(number) ||
        number < 0
      ) {
        toast.error('请输入非负整数');

        return false;
      }
    }

    savingRef.current = true;

    setSaving(true);

    try {

      // 并行保存所有修改的明细
      await Promise.all(
        dirtyIds.map(itemId => {

          // 注意：
          // actualQuantity 必须传入 number
          // 不能写成 actualQuantity?

          return updateStocktakeItem(
            stocktakeId,
            itemId,
            {
              actualQuantity: Number(
                actualSnapshot[itemId]
              ),
              reason: reasonSnapshot[itemId] ?? ''
            }
          );

        })
      );

      // 只清除本次保存成功且没有再次修改的项目
      setDirty(prev => {

        const next = { ...prev };

        for (const itemId of dirtyIds) {

          const sameActual =
            actualRef.current[itemId] ===
            actualSnapshot[itemId];

          const sameReason =
            reasonRef.current[itemId] ===
            reasonSnapshot[itemId];

          if (sameActual && sameReason) {
            delete next[itemId];
          }
        }

        return next;
      });

      if (showMessage) {
        toast.success('全部保存成功');
      }

      return true;

    } catch (e: any) {

      toast.error(
        e?.response?.data?.message ||
        e?.message ||
        '保存失败'
      );

      return false;

    } finally {

      savingRef.current = false;

      setSaving(false);

    }
  };

  // ==============================
  // 自动保存
  // 停止输入 1 秒后自动保存
  // ==============================

  useEffect(() => {

    if (!current) return;

    if (current.status !== 'counting') return;

    if (saving) return;

    const hasDirty = Object.values(dirty).some(Boolean);

    if (!hasDirty) return;

    const timer = setTimeout(() => {
      void saveAll(false);
    }, 1000);

    return () => {
      clearTimeout(timer);
    };

  }, [
    actual,
    reason,
    dirty,
    saving,
    current?.id,
    current?.status
  ]);

  // ==============================
  // 修改实盘数量
  // ==============================

  const handleActualChange = (
    itemId: string,
    value: string
  ) => {

    setActual(prev => ({
      ...prev,
      [itemId]: value
    }));

    setDirty(prev => ({
      ...prev,
      [itemId]: true
    }));

  };

  // ==============================
  // 修改差异原因
  // ==============================

  const handleReasonChange = (
    itemId: string,
    value: string
  ) => {

    setReason(prev => ({
      ...prev,
      [itemId]: value
    }));

    setDirty(prev => ({
      ...prev,
      [itemId]: true
    }));

  };

  // ==============================
  // 提交盘点 / 经办人确认 / 负责人审核
  // ==============================

  const finish = async () => {

    if (!current) return;

    if (savingRef.current) {
      toast.error('正在保存，请稍后再操作');
      return;
    }

    const stocktakeId = current.id;

    const status = current.status;

    // 先保存未保存的数据
    if (getDirtyIds().length > 0) {

      const saved = await saveAll(false);

      if (!saved) return;

    }

    // 提交前检查实盘数量
    if (status === 'counting') {

      const missing = (current.items || []).filter(i => {

        const value = actualRef.current[i.id];

        return value === undefined || value.trim() === '';

      }).length;

      if (missing > 0) {

        toast.error(
          `还有 ${missing} 条明细未录入实盘数量，请补充后再提交`
        );

        return;
      }

    }

    try {

      if (status === 'counting') {

        await submitStocktake(stocktakeId);

      } else if (status === 'pending_confirm') {

        await confirmStocktake(stocktakeId);

      } else if (status === 'pending_review') {

        await approveStocktake(stocktakeId);

      } else {

        toast.error('当前盘点单状态不支持此操作');

        return;

      }

      toast.success(
        status === 'counting'
          ? '已提交，等待经办人确认'
          : status === 'pending_confirm'
            ? '已确认，等待负责人审核'
            : '审核完成，库存已调整'
      );

      setCurrent(null);

      setDirty({});

      await load();

    } catch (e: any) {

      toast.error(
        e?.response?.data?.message ||
        e?.message ||
        '操作失败'
      );

    }
  };

  // ==============================
  // 取消盘点
  // ==============================

  const cancel = async () => {

    if (!current) return;

    if (savingRef.current) {
      toast.error('正在保存，请稍后再操作');
      return;
    }

    try {

      await cancelStocktake(current.id);

      toast.success('盘点已取消，库存锁定已解除');

      setCurrent(null);

      setDirty({});

      await load();

    } catch (e: any) {

      toast.error(
        e?.response?.data?.message ||
        e?.message ||
        '取消失败'
      );

    }
  };

  // ==============================
  // 关闭详情
  // ==============================

  const handleDetailOpenChange = (value: boolean) => {

    if (value) return;

    const hasDirty = Object.values(dirty).some(Boolean);

    if (hasDirty) {

      const confirmed = window.confirm(
        '还有未保存内容，确定离开吗？'
      );

      if (!confirmed) return;

    }

    setCurrent(null);

    setDirty({});

  };

  // ==============================
  // 页面 UI
  // ==============================

  return (

    <div className="space-y-6 p-6">

      {/* 页面标题 */}

      <div className="flex items-center justify-between">

        <div>

          <h1 className="flex items-center gap-2 text-2xl font-semibold">

            <ClipboardCheck />

            库存盘点

          </h1>

          <p className="mt-1 text-sm text-muted-foreground">

            盘点期间相关商品禁止入库和出库

          </p>

        </div>

        <div className="flex gap-2">

          <Button
            variant="outline"
            onClick={load}
          >

            <RefreshCw className="mr-2 size-4" />

            刷新

          </Button>

          <Button
            onClick={() => setCreateOpen(true)}
          >

            <Plus className="mr-2 size-4" />

            新建盘点

          </Button>

        </div>

      </div>

      {/* 盘点单列表 */}

      <Card>

        <CardHeader>

          <CardTitle>盘点单列表</CardTitle>

        </CardHeader>

        <CardContent>

          <Table>

            <TableHeader>

              <TableRow>

                <TableHead>单号</TableHead>

                <TableHead>仓库</TableHead>

                <TableHead>状态</TableHead>

                <TableHead>创建时间</TableHead>
                <TableHead>提交时间</TableHead>
                <TableHead>审批通过时间</TableHead>

                <TableHead className="text-right">
                  操作
                </TableHead>

              </TableRow>

            </TableHeader>

            <TableBody>

              {rows.map(r => (

                <TableRow key={r.id}>

                  <TableCell>
                    {r.orderNo}
                  </TableCell>

                  <TableCell>
                    {r.warehouse || '全部仓库'}
                  </TableCell>

                  <TableCell>

                    <Badge>
                      {labels[r.status] || r.status}
                    </Badge>

                  </TableCell>

                  <TableCell>

                    {r.createdAt
                      ? new Date(r.createdAt).toLocaleString()
                      : '-'}

                  </TableCell>

                  <TableCell>
                    {r.submittedAt ? new Date(r.submittedAt).toLocaleString() : '-'}
                  </TableCell>

                  <TableCell>
                    {r.approvedAt ? new Date(r.approvedAt).toLocaleString() : '-'}
                  </TableCell>

                  <TableCell className="text-right">

                    <Button
                      variant="link"
                      onClick={() => open(r.id)}
                    >
                      查看明细
                    </Button>

                  </TableCell>

                </TableRow>

              ))}

              {!rows.length && (

                <TableRow>

                  <TableCell
                    colSpan={7}
                    className="py-10 text-center text-muted-foreground"
                  >
                    暂无盘点单
                  </TableCell>

                </TableRow>

              )}

            </TableBody>

          </Table>

        </CardContent>

      </Card>

      {/* 新建盘点弹窗 */}

      <Dialog
        open={createOpen}
        onOpenChange={setCreateOpen}
      >

        <DialogContent>

          <DialogHeader>

            <DialogTitle>新建盘点</DialogTitle>

          </DialogHeader>

          <div className="space-y-4">

            <div>

              <Label>仓库</Label>

              <Popover>

                <PopoverTrigger asChild>

                  <Button
                    variant="outline"
                    role="combobox"
                    className="mt-1 w-full justify-between font-normal"
                  >

                    <span
                      className={cn(
                        !warehouse && 'text-muted-foreground'
                      )}
                    >

                      {warehouse || '选择或输入仓库名称'}

                    </span>

                    <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />

                  </Button>

                </PopoverTrigger>

                <PopoverContent className="w-[--radix-popover-trigger-width] p-0">

                  <Command>

                    <CommandInput
                      placeholder="搜索或输入仓库名称..."
                      value={
                        warehouse === '全部仓库'
                          ? ''
                          : warehouse
                      }
                      onValueChange={setWarehouse}
                    />

                    <CommandList>

                      <CommandEmpty>
                        没有匹配的仓库，可直接使用输入内容
                      </CommandEmpty>

                      <CommandItem
                        value="全部仓库"
                        onSelect={() =>
                          setWarehouse('全部仓库')
                        }
                      >

                        <Check
                          className={cn(
                            'mr-2 size-4',
                            warehouse === '全部仓库'
                              ? 'opacity-100'
                              : 'opacity-0'
                          )}
                        />

                        全部仓库

                      </CommandItem>

                      {warehouses.map(w => (

                        <CommandItem
                          key={w.id}
                          value={w.name}
                          onSelect={() =>
                            setWarehouse(w.name)
                          }
                        >

                          <Check
                            className={cn(
                              'mr-2 size-4',
                              warehouse === w.name
                                ? 'opacity-100'
                                : 'opacity-0'
                            )}
                          />

                          {w.name}（{w.code}）

                        </CommandItem>

                      ))}

                    </CommandList>

                  </Command>

                </PopoverContent>

              </Popover>

            </div>

            <div>

              <Label>备注</Label>

              <Input
                value={remark}
                onChange={e => setRemark(e.target.value)}
              />

            </div>

            <p className="text-sm text-muted-foreground">

              盘点表会初始化当前库存商品，并在创建后立即锁定相关库存。

            </p>

          </div>

          <DialogFooter>

            <Button
              variant="outline"
              onClick={() => setCreateOpen(false)}
            >
              取消
            </Button>

            <Button onClick={create}>
              创建并锁定
            </Button>

          </DialogFooter>

        </DialogContent>

      </Dialog>

      {/* 盘点详情弹窗 */}

      <Dialog
        open={!!current}
        onOpenChange={handleDetailOpenChange}
      >

        <DialogContent className="max-w-5xl">

          <DialogHeader>

            <DialogTitle>

              {current?.orderNo}

              {' · '}

              {labels[current?.status || '']}

            </DialogTitle>

          </DialogHeader>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-md border p-3 text-sm">
            <div><div className="text-xs text-muted-foreground">创建时间</div><div>{current?.createdAt ? new Date(current.createdAt).toLocaleString() : '-'}</div></div>
            <div><div className="text-xs text-muted-foreground">提交时间</div><div>{current?.submittedAt ? new Date(current.submittedAt).toLocaleString() : '-'}</div></div>
            <div><div className="text-xs text-muted-foreground">审批通过时间</div><div>{current?.approvedAt ? new Date(current.approvedAt).toLocaleString() : '-'}</div></div>
          </div>

          <div className="max-h-[60vh] overflow-auto">

            <Table>

              <TableHeader>

                <TableRow>

                  <TableHead>商品</TableHead>

                  <TableHead>账面</TableHead>

                  <TableHead>实盘</TableHead>

                  <TableHead>差异</TableHead>

                  <TableHead>原因</TableHead>

                  <TableHead />

                </TableRow>

              </TableHeader>

              <TableBody>

                {(current?.items || []).map(i => {

                  const value = actual[i.id];

                  const d =
                    value === undefined || value === ''
                      ? i.differenceQuantity
                      : Number(value) - i.bookQuantity;

                  return (

                    <TableRow key={i.id}>

                      <TableCell>

                        {i.productName}

                        <div className="text-xs text-muted-foreground">

                          {i.productCode}

                        </div>

                      </TableCell>

                      <TableCell>

                        {i.bookQuantity}

                      </TableCell>

                      <TableCell>

                        {current?.status === 'counting' ? (

                          <Input
                            className="w-24"
                            type="number"
                            min="0"
                            step="1"
                            value={actual[i.id] ?? ''}
                            disabled={saving}
                            onChange={e =>
                              handleActualChange(
                                i.id,
                                e.target.value
                              )
                            }
                          />

                        ) : (

                          i.actualQuantity ?? '-'

                        )}

                      </TableCell>

                      <TableCell
                        className={
                          d != null && d < 0
                            ? 'text-red-600'
                            : d != null && d > 0
                              ? 'text-green-600'
                              : ''
                        }
                      >

                        {d ?? '-'}

                      </TableCell>

                      <TableCell>

                        {current?.status === 'counting' ? (

                          <Input
                            value={
                              reason[i.id] ?? i.reason ?? ''
                            }
                            disabled={saving}
                            onChange={e =>
                              handleReasonChange(
                                i.id,
                                e.target.value
                              )
                            }
                          />

                        ) : (

                          i.reason || '-'

                        )}

                      </TableCell>

                      <TableCell />

                    </TableRow>

                  );

                })}

              </TableBody>

            </Table>

          </div>

          {/* 保存按钮 */}

          {current?.status === 'counting' && (

            <DialogFooter>

              <Button
                onClick={() => void saveAll()}
                disabled={saving || getDirtyIds().length === 0}
              >

                {saving ? '保存中...' : '保存全部'}

              </Button>

            </DialogFooter>

          )}

          {/* 流程操作按钮 */}

          {current?.status !== 'completed' &&
            current?.status !== 'cancelled' && (

              <DialogFooter>

                <Button
                  variant="outline"
                  onClick={cancel}
                  disabled={saving}
                >

                  取消盘点

                </Button>

                <Button
                  onClick={finish}
                  disabled={saving}
                >

                  {current?.status === 'counting'
                    ? '提交差异'
                    : current?.status === 'pending_confirm'
                      ? '经办人确认'
                      : current?.status === 'pending_review'
                        ? '审核并入账'
                        : '不可操作'}

                </Button>

              </DialogFooter>

            )}

        </DialogContent>

      </Dialog>

    </div>

  );
}
