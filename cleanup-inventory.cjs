const fs = require('fs');
const ts = require('./source/node_modules/typescript');
const changed = new Set();
function edit(file, fn) {
  const old = fs.readFileSync(file, 'utf8');
  const next = fn(old);
  if (next !== old) { fs.writeFileSync(file, next); changed.add(file); }
}
function astRemove(file, predicate) {
  edit(file, text => {
    const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const spans = [];
    function visit(node) {
      if (predicate(node)) { spans.push([node.getFullStart(), node.end]); return; }
      ts.forEachChild(node, visit);
    }
    visit(tree);
    for (const [start, end] of spans.sort((a,b)=>b[0]-a[0])) text = text.slice(0,start) + text.slice(end);
    return text;
  });
}
function declarations(file, names) {
  astRemove(file, n => ((ts.isMethodDeclaration(n) || ts.isFunctionDeclaration(n) || ts.isInterfaceDeclaration(n)) && names.includes(n.name?.text)) ||
    (ts.isVariableStatement(n) && n.declarationList.declarations.some(d => names.includes(d.name.getText()) || (ts.isArrayBindingPattern(d.name) && names.includes(d.name.elements[0]?.name?.getText())))));
}
function jsx(file, tag, match) {
  astRemove(file, n => ts.isJsxElement(n) && n.openingElement.tagName.getText() === tag && match(n.getText()));
}
function lines(file, pattern) { edit(file, s=>s.split(/(?<=\n)/).filter(l=>!pattern.test(l)).join('')); }
const client = 'source/client/src/';
const server = 'source/server/modules/';
const detail = client+'pages/ProductDetailPage/ProductDetailPage.tsx';
jsx(detail,'CanRole',s=>s.includes('成本价'));
astRemove(detail,n=>ts.isJsxExpression(n) && n.getText().startsWith('{isAdmin &&') && /成本价|库存总价值/.test(n.getText()));
jsx(detail,'div',s=>s.startsWith('<div className="space-y-2">') && s.includes('<Label>可售天数'));
jsx(detail,'div',s=>s.startsWith('<div>') && /<p className="text-sm text-muted-foreground mb-1">可售(天数|状态)/.test(s));
lines(detail,/CostPriceDisplay|costPrice:|const ability =|const isAdmin =|import \{ useContext \}|import \{ CanRole, AbilityContext|import \{ Badge \}/);
// Badge is still used for movement types.
edit(detail,s=>s.replace("import { Label } from '@/components/ui/label';", "import { Label } from '@/components/ui/label';\nimport { Badge } from '@/components/ui/badge';"));
const products = client+'pages/ProductsPage/ProductsPage.tsx';
jsx(products,'Dialog',s=>s.includes('open={isAutomationModalOpen}'));
jsx(products,'div',s=>s.startsWith('<div className="space-y-2">') && s.includes('htmlFor="costPrice"'));
jsx(products,'Button',s=>s.includes("statusFilter === 'overstock'"));
declarations(products,['handleUpdateSellableDays','loadAutomationConfig','handleUpdateAutomationConfig','openAutomationModal','getStatusBadge','formatSellableDays','isUpdatingSellableDays','isAutomationModalOpen','automationConfig','automationLoading','executionIntervalDays']);
edit(products,s=>s.replace(/, (updateSellableDays|getAutomationConfig|updateAutomationConfig|AutomationTriggerConfig|UpdateAutomationTriggerRequest)\b/g,'')
  .replace(/costPrice: '', ?/g,'').replace(/'currentStock' \| 'sellableDays'/g,"'currentStock'")
  .replace("useState<'currentStock' | null>('sellableDays')", "useState<'currentStock' | null>(null)")
  .replace("setSortOrder(field === 'sellableDays' ? 'asc' : 'desc'); // 可售天数默认升序（预警优先）", "setSortOrder('desc');")
  .replace('// 排序状态 - 默认按可售天数升序排列','// 排序状态 - 默认使用服务端排序'));
lines(products,/CostPriceDisplay|^\s*costPrice:|\/\/ 一键更新可售天数|\/\/ 自动化任务配置状态|\/\* 自动化任务配置/);
const analytics = client+'pages/AnalyticsPage/AnalyticsPage.tsx';
jsx(analytics,'Card',s=>s.includes('平均周转天数'));
lines(analytics,/平均周转天数: /);
edit(analytics,s=>s.replace('ArrowDownLeft, Package, Loader2','ArrowDownLeft, Loader2').replace('lg:grid-cols-4','lg:grid-cols-3'));
const api=client+'api/index.ts';
const removedTypes=['UpdateSellableDaysRequest','UpdateSellableDaysResult','AutomationTriggerConfig','UpdateAutomationTriggerRequest'];
declarations(api,['updateSellableDays','getAutomationConfig','updateAutomationConfig']);
lines(api,new RegExp('^\\s*('+removedTypes.join('|')+'),|自动化任务配置 API'));
const shared='source/shared/api.interface.ts';
declarations(shared,[...removedTypes,'ProductTurnoverItem']);
lines(shared,/^\s*(costPrice|stockValue|totalStockValue|turnoverTop15|avgTurnoverDays)\??:/);
astRemove(shared,n=>ts.isPropertySignature(n) && ts.isInterfaceDeclaration(n.parent) && n.parent.name.text==='Product' && ['sellableDays','sellableStatus'].includes(n.name.getText()));
edit(shared,s=>s.replace("'currentStock' | 'sellableDays'", "'currentStock'").replace('库存成本趋势数据','库存数量趋势数据'));
edit(client+'utils/excel-import.ts',s=>s.replace(/\s*costPrice: number;/,'').replace('costPrice: 0, ',''));
const controller=server+'product/product.controller.ts';
declarations(controller,['updateSellableDays']);
lines(controller,new RegExp('^\\s*('+removedTypes.join('|')+'),'));
edit(controller,s=>s.replace("'currentStock' | 'sellableDays'", "'currentStock'"));
const service=server+'product/product.service.ts';
declarations(service,['calculateSellableDays','updateSellableDays','getAutomationConfig','updateAutomationConfig']);
lines(service,new RegExp('^\\s*('+removedTypes.join('|')+'),|\\bcostPrice\\b|\\bstockValue\\b|^\\s*sellableDays:|updateData.sellableDays|sellableStatus: record.sellableStatus'));
edit(service,s=>s.replace(', automationConfig,', ',').replace(/\} else if \(sortField === 'sellableDays'\) \{[\s\S]*?(?=\} else)/,'') );
const analyticsService=server+'analytics/analytics.service.ts';
declarations(analyticsService,['getInventoryCostTrend','getProductTurnoverRanking','getCategoryDistribution','getWarehouseDistribution','getDashboardSummary','avgTurnoverDays']);
lines(analyticsService,/^\s*turnoverTop15,|this.getProductTurnoverRanking\(15\),|^\s*avgTurnoverDays,|\/\/ 计算平均周转天数/);
edit(analyticsService,s=>s.replace(', ProductTurnoverItem','').replace('// 库存价值无历史快照，使用当前总库存价值作为基准','// 以当前库存数量为基准').replace('// 根据每日出入库金额倒推历史值（近似估算）','// 根据每日出入库数量倒推历史库存（近似估算）').replaceAll('汇总入库金额','汇总入库数量').replaceAll('汇总出库金额','汇总出库数量'));
const dashboardService=server+'dashboard/dashboard.service.ts';
declarations(dashboardService,['getDashboardStats','getInventoryDistribution','getTrendData']);
lines(dashboardService,/value: sql<number>.*product.costPrice|value: Number\(item.value\)/);
// CategoryStats is shared with quantity-based warehouse distribution; use count here.
edit(dashboardService,s=>s.replace("category: item.category || '未分类',", "category: item.category || '未分类',\n        value: Number(item.count),"));
// Remove unused financial/sales fields from product mock fixtures, preserving alert fixtures.
const mock=server+'mock/mock-data.ts';
lines(mock,/^\s*(costPrice|stockValue):/);
astRemove(mock,n=>ts.isPropertyAssignment(n) && ['sellableDays','sellableStatus'].includes(n.name.getText()) && ts.isObjectLiteralExpression(n.parent) && n.parent.properties.some(p=>p.name?.getText()==='status'));
// Remove stale display terminology only; alert conditions and thresholds stay unchanged.
edit(client+'pages/AlertsPage/AlertsPage.tsx',s=>s.replaceAll('滞销','超库存').replaceAll('避免影响正常销售','保障正常领用').replaceAll('已无法销售','已无可用库存'));
for (const file of [client+'components/CostPriceDisplay.tsx']) { fs.unlinkSync(file); changed.add(file); }
fs.writeFileSync('cleanup-changed.json',JSON.stringify([...changed],null,2));
console.log([...changed].join('\n'));
