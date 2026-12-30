# SQLite 本地数据库

SQLite 已接入 Nest 应用启动流程。`LocalSQLiteModule` 在启动时打开业务库和独立审计库，初始化基础表并按版本执行本目录下的业务迁移。数据库默认放在 Windows `%LOCALAPPDATA%\InventoryDemo`；可用 `INVENTORY_DATA_DIR` 指定目录。

## 主要文件

- `business.schema.ts`：当前 Drizzle SQLite 业务表定义。
- `migrations/`：按序且带 SHA-256 校验的不可变 SQL 迁移。已应用迁移不能被改写或缺失。
- `sqlite.provider.ts`、`sqlite.config.ts`：SQLite 连接和用户数据目录。
- `sqlite.module.ts`、`sqlite.migrations.ts`：启动初始化、迁移执行和关闭时 WAL checkpoint。
- `persistence.service.ts`：同步 Outbox、待投递审计和哈希链的基础方法。

## 当前范围和限制

- 现有 Nest 业务服务使用 `LOCAL_DRIZZLE_DATABASE` 和 SQLite Schema；PostgreSQL Schema `server/database/schema.ts` 未作为当前运行时 Schema 使用。
- `LocalPersistenceService` 已注册，但业务写路径尚未统一调用 `appendOperation()`，待投递审计也没有形成完整运行流程。
- 三节点 P2P 同步、节点身份配对、冲突解决、完整快照恢复和 Windows EXE 打包尚未完成。不能把当前本地 SQLite 版本描述为已完成这些能力。
- `server/modules/maintenance/*.sql` 和 `server/database/migrations/20261225_stocktake_lifecycle_timestamps.sql` 是 PostgreSQL 遗留脚本，不由 SQLite 启动流程执行；不要在 SQLite 上运行它们。

## 验证命令

在 `source/` 目录使用 Windows PowerShell：

```powershell
npm.cmd run type:check
npm.cmd run build:server
npm.cmd run build:client
```

运行 `npm.cmd start` 启动受密码保护的本地服务；`npm.cmd run start:local-test` 仅用于本机开发测试，会自动提供测试身份。
