import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { getPendingOutboundCompletion, completeOutboundRecipients } from '@/api';
import type { PendingOutboundCompletion } from '@shared/api.interface';

const deviceStatusOptions = ['', '调拨', '封存', '归还', '借用', '老旧', '房总经理归还', '领用', '收回'];

export default function OutboundCompletionPage() {
  const [rows, setRows] = useState<PendingOutboundCompletion[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string[]>([]);
  const [values, setValues] = useState<Record<string, { recipientName: string; recipientDepartment: string; deviceStatus: string }>>({});

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const pending = await getPendingOutboundCompletion();
      setRows(pending);
      setValues(current => Object.fromEntries(pending.map(row => [
        `${row.recordId}:${row.productId}`,
        current[`${row.recordId}:${row.productId}`] || { recipientName: row.recipientName, recipientDepartment: row.recipientDepartment, deviceStatus: row.deviceStatus },
      ])));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '读取待补全出库记录失败。');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const saveRecord = async (recordId: string) => {
    const recordRows = rows.filter(row => row.recordId === recordId);
    if (recordRows.some(row => {
      const value = values[`${row.recordId}:${row.productId}`];
      return !value?.recipientName.trim() || !value?.recipientDepartment.trim();
    })) {
      toast.error('请填写该出库单所有待补明细的领用人和领用部门。');
      return;
    }
    setSaving(current => [...current, recordId]);
    try {
      await completeOutboundRecipients(recordId, { items: recordRows.map(row => ({ productId: row.productId, ...values[`${row.recordId}:${row.productId}`] })) });
      toast.success('领用信息已保存。');
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '保存领用信息失败。');
    } finally { setSaving(current => current.filter(id => id !== recordId)); }
  };

  const groups = [...new Set(rows.map(row => row.recordId))];
  return <div className="w-full space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-2xl font-bold">出库信息待补全</h1><p className="mt-1 text-sm text-muted-foreground">快速出库后补录领用人和领用部门；记录会保留出库时间与操作员。</p></div><Button variant="outline" onClick={() => void reload()} disabled={loading}>刷新</Button></div>
    {loading ? <div className="rounded-lg border p-8 text-center text-muted-foreground">正在加载…</div> : groups.length === 0 ? <div className="rounded-lg border p-8 text-center text-muted-foreground">当前没有待补全的出库记录。</div> : groups.map(recordId => {
      const recordRows = rows.filter(row => row.recordId === recordId);
      return <section key={recordId} className="overflow-hidden rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3"><div className="text-sm"><strong>单号：{recordRows[0].orderNo || recordId}</strong><span className="ml-3 text-muted-foreground">{new Date(recordRows[0].createdAt).toLocaleString()}</span><span className="ml-3 text-muted-foreground">操作员：{recordRows[0].operator}</span></div><Button onClick={() => void saveRecord(recordId)} disabled={saving.includes(recordId)}>{saving.includes(recordId) ? '保存中…' : '保存本单'}</Button></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-sm"><thead className="bg-muted/60"><tr><th className="px-4 py-2 text-left">商品 / 序列号</th><th className="px-4 py-2 text-left">数量</th><th className="px-4 py-2 text-left">设备状态</th><th className="px-4 py-2 text-left">领用人</th><th className="px-4 py-2 text-left">领用部门</th></tr></thead><tbody className="divide-y">{recordRows.map(row => { const key = `${row.recordId}:${row.productId}`; const value = values[key] || { recipientName: '', recipientDepartment: '', deviceStatus: row.deviceStatus }; return <tr key={key}><td className="px-4 py-3">{row.productName}<div className="text-xs text-muted-foreground">序列号：{row.serialNumber || '未填写'}</div></td><td className="px-4 py-3">{row.quantity}</td><td className="px-4 py-3"><select className="w-full rounded-md border bg-background px-3 py-2" value={value.deviceStatus} onChange={event => setValues(current => ({ ...current, [key]: { ...value, deviceStatus: event.target.value } }))}><option value="">默认出库（空白）</option>{deviceStatusOptions.filter(Boolean).map(status => <option key={status} value={status}>{status}</option>)}</select></td><td className="px-4 py-3"><input className="w-full rounded-md border bg-background px-3 py-2" value={value.recipientName} onChange={event => setValues(current => ({ ...current, [key]: { ...value, recipientName: event.target.value } }))} placeholder="填写领用人" /></td><td className="px-4 py-3"><input className="w-full rounded-md border bg-background px-3 py-2" value={value.recipientDepartment} onChange={event => setValues(current => ({ ...current, [key]: { ...value, recipientDepartment: event.target.value } }))} placeholder="填写领用部门" /></td></tr>; })}</tbody></table></div>
      </section>;
    })}
  </div>;
}
