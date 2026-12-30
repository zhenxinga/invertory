# SQLite 迁移阶段 A：审计与实施清单

## 当前基线

- 原项目仍由 `PlatformModule` 提供 PostgreSQL 数据库连接。
- `server/database/schema.ts` 是 PostgreSQL Drizzle Schema，含 RLS、JSONB、数组、自定义复合类型和 PostgreSQL 专有索引。
- 多个业务服务注入平台 `DRIZZLE_DATABASE`，并使用 PostgreSQL SQL。不可仅替换 Provider。
- 工作分支：`feat/sqlite-phase-a`。开始修改前基线提交为 `1d9fa87`。

## 阶段 A 范围

目标是先得到单机 SQLite 业务版本。保持 React API 合同与既有业务行为，分步迁移；本阶段不宣称完成 LAN 同步、三节点冲突解决、快照恢复或 EXE 打包。

### 执行清单

- [ ] 审计并引入 SQLite Provider、路径配置和基础持久化表；不得提前注册到应用模块。
- [ ] 修复审计 outbox 投递的崩溃恢复与幂等性，并验证链头只按连续序号前进。
- [ ] 逐表建立 SQLite Drizzle Schema，保留 PostgreSQL 原 Schema 作为迁移参考。
- [ ] 把 UUID、时间、布尔、JSON、附件数组和用户标识转换为 SQLite 可存储表示，同时保留 API 类型边界。
- [ ] 迁移业务 Service 的注入类型与 SQL，优先低风险读写路径。
- [ ] 对库存变更保证校验、业务记录和事件 outbox 在同一 SQLite 事务中；禁止以 LWW 处理库存冲突。
- [ ] 以迁移脚本处理已有数据，不覆盖或静默丢弃用户数据。
- [ ] 完成类型检查、迁移验证和核心业务回归验证后，才切换应用数据库入口。

## 已发现的兼容性风险

1. Schema 中存在 19 个 PostgreSQL 表、RLS policy、JSONB、复合类型、数组与专有索引。SQLite 版本必须逐表映射，不能复制生成文件后只改导入。
2. 业务服务依赖平台数据库 Token 和 `PostgresJsDatabase`。PostgreSQL 查询包含 `ILIKE`、`ANY`、JSONB 展开/运算、类型转换与事务语义。
3. `better-sqlite3` 的事务回调必须同步执行。现有异步事务回调不可直接传入同步事务包装器。
4. SQLite 不提供 PostgreSQL RLS。授权要由 NestJS Guard/Service 显式执行，并做 API 边界回归验证。
5. 两个独立 SQLite 文件无法跨库原子提交。业务 outbox 必须保留，审计传递失败应可重试并可观测。
6. SQLite Schema 文件与 PostgreSQL Schema 文件必须分离，避免既有平台构建仍误加载 SQLite 定义。

## ZIP 脚手架审计：审计投递

原实现存在以下问题：

- 每次投递都先按当前链头计算下一序号和哈希，再 `INSERT OR IGNORE`；若记录已存在，仍以新计算值更新链头。
- 只比较 `record_hash`，未确认现存记录的 node、序号和前序哈希，也未确认它是否为当前链尾。
- 审计库提交后、业务 outbox 标记前崩溃虽可重试，但重试必须读取已提交事件并据其真实序号修复/确认链头，不能重算并覆盖。
- 投递顺序按时间和随机 ID，不能保证同一节点事件按业务节点序号追加。
- 业务 outbox 标记与审计数据库提交是跨库操作，必须维持“先审计库事务提交，再标记业务 outbox”的顺序；失败时不能吞掉待处理记录。

修复规则：每节点只允许连续追加序号；已存在 audit_id 时校验内容、序号及链关系，只有它确实是当前链尾或已在链中且哈希一致才视为幂等成功。发现不一致时抛错并保留 outbox 待处理状态。链头从 `audit_events` 的真实连续尾部维护，不能因重试回退或跳号。

## 回滚

所有迁移在 `feat/sqlite-phase-a` 分支进行。每个可验证阶段独立提交；若阶段失败，使用 `git revert <commit>` 或切回基线 `1d9fa87`。不删除 PostgreSQL Schema、现有业务模块或用户数据库文件。

## 本次实施进度（2026-12-30）

已切到 SQLite Provider 的服务：订单号、系统配置、通知、邮件配置、仓库、Dashboard、Analytics、入库、出库、盘点。订单号生成、库存流水创建/数量更新/撤销、盘点确认与库存调整均使用同步 SQLite 事务；库存条件更新、盘点期间锁定、预警更新与单据写入在同一事务内完成。

已通过验证：服务 TypeScript 检查、Nest 构建；订单号、仓库、Dashboard、Analytics、入库/出库 CRUD 与不足库存回滚、盘点审批与重复审批拒绝的临时 SQLite 数据库验证。

仍未完成：其他 PostgreSQL 服务和 PlatformModule 入口、业务变更事件 Outbox 接入、旧 PostgreSQL 数据导入、整体应用启动/前端回归、审计和同步/快照/EXE。入库/出库列表筛选当前在应用层完成，记录量增长后需改成 SQLite 查询分页。

## 商品与告警模块进度（2026-12-30）

商品、常规告警和分组告警服务已改用本地 SQLite Provider。商品 CRUD、分页/状态筛选、阈值配置、库存字段与资产台账写入、仓库库存汇总已用临时数据库验证。商品若已有盘点明细或盘点调整历史，删除会返回冲突，保护盘点记录与外键完整性。

告警库存规则统一为：库存严格低于安全库存才生成紧急告警；库存达到安全线后自动解除；同步操作幂等并合并同商品的重复活动告警。修复了原同步逻辑会给所有商品创建告警的问题。分组告警规则和事件现在持久化在 SQLite `automation_config` 表，组库存规则已验证。

仍需注意：商品、告警和流水列表当前会先读取记录再在应用层筛选/分页；大数据量下应增加等价的 SQLite 查询分页。其他尚未迁移的 PostgreSQL 模块仍使 `PlatformModule` 保留，现阶段不能宣称应用已完全脱离 PostgreSQL。
