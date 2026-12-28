import React, { useEffect, useState } from 'react';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';

type Rule = {
  warehouse: string; category: string; model: string; unit: string; owner: string;
  lower: number; upper: number | null; countDays: number | null;
  enabled: boolean; zeroAlert: boolean;
};
type Props = { compact?: boolean; mode?: 'center' | 'config' };
const emptyRule = (): Rule => ({ warehouse: '', category: '', model: '', unit: '', owner: '', lower: 0, upper: null, countDays: null, enabled: true, zeroAlert: true });
const labels: Record<string, string> = { normal: '正常', out_of_stock: '缺货', low_stock: '低库存', overstock: '超库存', overdue: '盘点超期' };

async function request(method = 'GET', suffix = '', data?: unknown) {
  const response = await axiosForBackend({ url: '/api/group-alerts' + suffix, method, data });
  if (response.data?.error) throw new Error(response.data.error.message);
  return response.data;
}

export default function GroupAlertsPage({ compact = false, mode = 'center' }: Props) {
  const configOnly = mode === 'config';
  const [data, setData] = useState<any>({ groups: [], events: [] });
  const [error, setError] = useState('');
  const [tab, setTab] = useState(configOnly ? 'groups' : 'active');
  const [search, setSearch] = useState('');
  const [rule, setRule] = useState<Rule | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  async function load() {
    try { setData(await request()); setError(''); }
    catch (e: any) { setError(e.message || '预警数据加载失败'); }
  }
  useEffect(() => { void load(); const timer = setInterval(() => { void load(); }, 15000); return () => clearInterval(timer); }, []);
  const active = data.events.filter((e: any) => !e.resolvedAt);
  const inventory = active.filter((e: any) => e.kind === 'inventory');
  useEffect(() => { window.dispatchEvent(new CustomEvent('group-alert-count', { detail: error ? null : inventory.length })); }, [data, error]);
  function edit(group?: any) {
    setRule(group?.rule ? { ...group.rule } : { ...emptyRule(), warehouse: group?.warehouse || '', category: group?.category || '', model: group?.model || '', unit: group?.unit || '' });
  }
  async function save() {
    if (!rule) return;
    setSaving(true);
    try { setData(await request('PUT', '/rules', rule)); setRule(null); toast.success('规则已保存，预警已按新配置重新计算'); }
    catch (e: any) { toast.error(e.response?.data?.message || e.message || '规则保存失败'); }
    finally { setSaving(false); }
  }
  const rows = (configOnly || tab === 'groups'
    ? data.groups
    : tab === 'history' ? data.events.filter((e: any) => e.resolvedAt) : active)
    .filter((g: any) => [g.warehouse, g.category, g.model, g.owner].join(' ').toLowerCase().includes(search.toLowerCase()));

  return <section className="space-y-4 rounded-lg border bg-card p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-semibold">{configOnly ? '分组预警配置' : compact ? '库存预警' : '预警中心'}</h1>
        {configOnly && <p className="mt-1 text-sm text-muted-foreground">规则保存后立即按仓库区域、资产类别、型号和单位重新计算，并同步到预警中心。</p>}</div>
      <div className="flex gap-2"><Button variant="outline" onClick={() => void load()}>刷新</Button>{!compact && <Button onClick={() => edit()}>新增分组规则</Button>}</div>
    </div>
    {!configOnly && <p>当前库存预警 {inventory.length} 组：缺货 {inventory.filter((e: any) => e.type === 'out_of_stock').length} 组、低库存 {inventory.filter((e: any) => e.type === 'low_stock').length} 组、超库存 {inventory.filter((e: any) => e.type === 'overstock').length} 组；待盘点提醒 {active.filter((e: any) => e.kind === 'stocktake').length} 组。</p>}
    <p className="text-sm text-muted-foreground">库存按分组汇总；低于下限、零库存（启用时）、高于上限或超过盘点周期时触发。每 15 秒刷新一次。</p>
    {error && <p role="alert" className="text-sm text-destructive">{error}。当前数据可能不是最新状态。</p>}
    {!configOnly && !compact && <div className="flex flex-wrap gap-2">{[['active', '当前预警'], ['groups', '库存分组 / 规则'], ['history', '已解除历史']].map(([key, title]) => <Button key={key} variant={tab === key ? 'default' : 'outline'} onClick={() => setTab(key)}>{title}</Button>)}<Input className="max-w-sm" aria-label="搜索分组" placeholder="搜索仓库、类别、型号或负责人" value={search} onChange={e => setSearch(e.target.value)} /></div>}
    {configOnly && <Input className="max-w-sm" aria-label="搜索分组" placeholder="搜索仓库、类别或型号" value={search} onChange={e => setSearch(e.target.value)} />}
    <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-sm"><thead><tr>{['状态', '仓库区域', '资产类别', '资产型号', '当前库存', '下限 / 上限', '缺口 / 超出', '负责人', '操作'].map(x => <th key={x} className="p-3 text-left">{x}</th>)}</tr></thead><tbody>
      {rows.map((row: any) => { const group = data.groups.find((x: any) => x.key === row.key); const r = group?.rule; const groupMode = configOnly || tab === 'groups'; const amountColor = row.type === 'low_stock' || row.type === 'out_of_stock' ? 'text-red-600 font-semibold' : row.type === 'overstock' ? 'text-green-600 font-semibold' : ''; return <tr key={row.id || row.key} className="border-t even:bg-muted/30"><td className="p-3">{groupMode ? (r?.enabled ? labels[row.status] || '未触发' : '规则已停用') : <>{row.resolvedAt ? '已解除 · ' : ''}{labels[row.type] || '未知'}{row.type === 'overdue' ? `（${row.overdueCount} 项）` : ''}</>}</td><td className="p-3">{row.warehouse || '未填写'}</td><td className="p-3">{row.category || '未填写'}</td><td className="p-3">{row.model || '未填写'}</td><td className="p-3"><Button variant="link" onClick={() => setDetail(group)} disabled={!group}>{row.quantity} {group?.unit}</Button></td><td className="p-3">{r ? `${r.lower} / ${r.upper ?? '不限'}` : '未配置'}</td><td className={`p-3 ${groupMode ? '' : amountColor}`}>{row.type === 'overdue' ? '—' : row.amount ?? 0}</td><td className="p-3">{row.owner || r?.owner || '未指定'}</td><td className="p-3">{groupMode ? <Button variant="outline" onClick={() => edit(group)}>配置规则</Button> : <Button variant="outline" disabled={row.isRead} onClick={async () => { try { setData(await request('PATCH', `/${row.id}/read`)); } catch (e: any) { toast.error(e.message || '标记已读失败'); } }}>{row.isRead ? '已读' : '标为已读'}</Button>}</td></tr>; })}
    </tbody></table>{!rows.length && <p className="p-6 text-muted-foreground">{configOnly || tab === 'groups' ? '暂无库存分组，可新增规则监控指定分组。' : '暂无符合条件的预警。'}</p>}</div>

    <Dialog open={!!rule} onOpenChange={v => !v && setRule(null)}><DialogContent><DialogHeader><DialogTitle>分组预警规则</DialogTitle></DialogHeader>{rule && <div className="max-h-[70vh] space-y-3 overflow-y-auto">{([['warehouse', '仓库区域'], ['category', '资产类别'], ['model', '资产型号'], ['unit', '单位'], ['owner', '负责人']] as const).map(([key, title]) => <label className="block" key={key}>{title}<Input value={rule[key]} onChange={e => setRule({ ...rule, [key]: e.target.value })} /></label>)}{([['lower', '安全库存下限'], ['upper', '安全库存上限（留空不限）'], ['countDays', '盘点周期天数（留空不提醒）']] as const).map(([key, title]) => <label className="block" key={key}>{title}<Input type="number" min={key === 'countDays' ? 1 : 0} step="1" value={rule[key] ?? ''} onChange={e => setRule({ ...rule, [key]: e.target.value === '' ? null : Number(e.target.value) })} /></label>)}<label className="flex items-center gap-2"><input type="checkbox" checked={rule.enabled} onChange={e => setRule({ ...rule, enabled: e.target.checked })} />启用规则</label><label className="flex items-center gap-2"><input type="checkbox" checked={rule.zeroAlert} onChange={e => setRule({ ...rule, zeroAlert: e.target.checked })} />零库存提醒</label><Button disabled={saving} onClick={() => void save()}>{saving ? '保存中…' : '保存规则'}</Button></div>}</DialogContent></Dialog>
    <Dialog open={!!detail} onOpenChange={v => !v && setDetail(null)}><DialogContent><DialogHeader><DialogTitle>{detail?.model} · 资产明细</DialogTitle></DialogHeader><div className="max-h-[60vh] overflow-auto">{detail?.items.map((i: any) => <div key={i.id} className="border-b py-3"><a className="text-primary" href={`/products/${i.id}`}>{i.code} · {i.name}</a><p>当前数量：{i.quantity}；最近完成盘点：{i.countedAt ? new Date(i.countedAt).toLocaleString() : '从未盘点'}</p></div>)}{detail?.items.length === 0 && <p>当前无资产记录，库存按 0 计算。</p>}</div></DialogContent></Dialog>
  </section>;
}
