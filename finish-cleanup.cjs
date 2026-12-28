const fs = require('fs');
const changed = new Set(JSON.parse(fs.readFileSync('cleanup-changed.json','utf8')));
function edit(file, fn) {const old=fs.readFileSync(file,'utf8'),next=fn(old); if(old!==next){fs.writeFileSync(file,next);changed.add(file);}}
function lines(file,re){edit(file,s=>s.split(/(?<=\n)/).filter(l=>!re.test(l)).join(''));}
lines('source/server/modules/product/product.service.ts',/^\s*status: record.sellableStatus|^\s*ProductStatus,/);
lines('source/server/modules/mock/mock-data.ts',/^\s*status: .*ProductStatus|^\s*ProductStatus,|^\s*SellableStatus,|^\s*sellable(Days|Status):/);
lines('source/shared/api.interface.ts',/^\s*status: ProductStatus;|^\s*sellable(Days|Status):/);
// These fields were only copied as alert metadata, never used in alert conditions.
for(const name of ['alert/alert.service.ts','inbound/inbound.service.ts','outbound/outbound.service.ts'])
  lines('source/server/modules/'+name,/^\s*sellable(Days|Status):|^\s*SellableStatus,/);
edit('source/client/src/pages/ProductsPage/ProductsPage.tsx',s=>s.replace("'received' | 'overstock'", "'received'"));
edit('source/server/modules/analytics/analytics.service.ts',s=>s.replace('const result: { date: string; value: number }[] = [];','const result: { date: string; quantity: number }[] = [];'));
edit('source/shared/api.interface.ts',s=>s.replace('货品状态（基于可售天数）','旧库存数量状态（预警规则兼容）').replace('可售状态（基于可售天数分级）','旧预警状态类型，暂供库存数量规则内部使用').replace('可售天数预警阈值配置','旧库存数量预警阈值配置（保留原字段名以兼容现有配置）').replace('预警类型（基于可售天数）','预警类型'));
edit('source/client/src/pages/ProductDetailPage/ProductDetailPage.tsx',s=>s.replace('  // 权限检查\r\n',''));
for(const file of changed) if(fs.existsSync(file)) edit(file,s=>s.replace(/(?:\r?\n)[ \t]*(?:\r?\n)[ \t]*(?:\r?\n)/g,'\n\n'));
fs.writeFileSync('cleanup-changed.json',JSON.stringify([...changed],null,2));
console.log('Updated files:',changed.size);
