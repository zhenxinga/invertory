import { inventoryColumns, type AssetLedger, type Product } from '@shared/api.interface';
import { Input } from '@/components/ui/input';

function toDateInput(value: string) {
  return /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}` : value;
}

function fromDateInput(value: string) {
  return value ? value.replaceAll('-', '') : '';
}

export function AssetLedgerFields({ value, onChange, products = [] }: { value?: AssetLedger | null; onChange: (ledger: AssetLedger) => void; products?: Product[] }) {
  const options = new Map<string, string[]>();
  for (const key of inventoryColumns) {
    const values = new Set<string>();
    for (const product of products) {
      const item = product.assetLedger?.[key];
      if (item?.trim()) values.add(item.trim());
    }
    options.set(key, [...values].sort((a, b) => a.localeCompare(b, 'zh-CN')));
  }

  return (
    <details className="col-span-full" open>
      <summary className="cursor-pointer font-medium">资产台账字段（17列）</summary>
      <p className="mt-1 text-xs text-muted-foreground">字段可直接输入；有历史值时也可从下拉列表选择。日期字段使用日期选择器。</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-3">
        {inventoryColumns.map((key, index) => {
          const current = value?.[key] ?? '';
          const isDate = key.includes('日期');
          const listId = `asset-ledger-options-${index}`;
          return (
            <label key={key} className="text-sm">
              {key}
              <Input
                type={isDate ? 'date' : 'text'}
                value={isDate ? toDateInput(current) : current}
                list={isDate ? undefined : listId}
                onChange={(e) => onChange({ ...value, [key]: isDate ? fromDateInput(e.target.value) : e.target.value })}
              />
              {!isDate && (
                <datalist id={listId}>
                  {(options.get(key) || []).map((option) => <option key={option} value={option} />)}
                </datalist>
              )}
            </label>
          );
        })}
      </div>
    </details>
  );
}
