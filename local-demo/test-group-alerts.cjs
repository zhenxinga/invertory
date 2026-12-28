const assert = require('node:assert/strict');
const { GroupAlertService } = require('./runtime/server/modules/alert/group-alert.module');
let state = { rules: {}, events: [] };
let products = [1,2,3].map(id => ({ id: String(id), name: 'Dell R740', category: '服务器', currentStock: 12, assetLedger: { '库房区域': '五楼弱电间' } }));
let calls = 0;
const tx = {
  execute: async () => {
    calls++;
    if (calls === 1) return [{ data: state }];
    return [];
  },
  select: () => ({ from: async () => products }),
};
const service = new GroupAlertService({ transaction: async fn => { calls=0; return fn(tx); } });
const rule = { warehouse:'五楼弱电间', category:'服务器', model:'Dell R740', unit:'', owner:'张三', lower:36, upper:40, countDays:null, enabled:true, zeroAlert:true };
(async () => {
  let x = await service.snapshot();
  assert.equal(x.groups[0].quantity,36);
  assert.equal(x.events.length,0);
  x = await service.save(rule);
  assert.equal(x.events.length,0, '等于下限不预警');
  products[0].currentStock=11;
  x=await service.snapshot();
  assert.equal(x.events[0].type,'low_stock');
  assert.equal(x.events[0].amount,1);
  const id=x.events[0].id;
  x=await service.snapshot({read:id});
  assert.equal(x.events.length,1);
  assert.equal(x.events[0].isRead,true);
  assert.equal(x.events[0].resolvedAt,undefined);
  products[0].currentStock=12;
  x=await service.snapshot();
  assert.ok(x.events[0].resolvedAt);
  products=[];
  x=await service.snapshot();
  assert.equal(x.groups[0].quantity,0);
  assert.equal(x.events[0].type,'out_of_stock');
  await service.save({...rule,enabled:false});
  assert.ok(state.events.every(e=>e.resolvedAt));
  await assert.rejects(async()=>service.save({...rule,upper:2}));
  console.log('PASS: 12+12+12=36, threshold boundary, deduplication, read versus resolved, zero-stock retention, disable and validation');
})().catch(e=>{console.error(e);process.exitCode=1;});
