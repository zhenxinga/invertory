# PostgreSQL 遗留项审计

审计更新：2026-12-30。本文记录当前 `source/` 主项目的运行状态和仍留在仓库中的 PostgreSQL 历史文件。已删除的旧 `local-demo/` 不再是构建或启动目标。

## 当前运行状态

- Nest 入口使用本地 `main.ts` 配置和 `LocalAuthModule`，不再导入 `PlatformModule` 或调用 `configureApp()`。
- 当前业务服务使用 SQLite Provider；启动时创建/打开本地 SQLite 数据库并执行 SQLite 版本迁移。
- 本地登录、会话、角色守卫和 Windows 启动命令已由项目内代码提供。
- `local-demo/` 的 Docker、PostgreSQL、旧启动适配和生成的 `runtime/` 副本已经删除。

## 仍需处理的遗留内容

| 遗留内容 | 当前状态 | 后续处理 |
| --- | --- | --- |
| `source/server/database/schema.ts` | PostgreSQL `pgTable` Schema；当前活动服务不导入它 | 确认旧 PostgreSQL 数据迁移需求后，保留为只读参考或移入明确的 archive；不要接入 SQLite 启动 |
| `source/server/modules/maintenance/*.sql` | PostgreSQL 运维脚本；当前启动不会执行 | 逐个确认是否仍有旧库运维价值，再归档或删除；绝不能在 SQLite 上运行 |
| `source/server/database/migrations/20261225_stocktake_lifecycle_timestamps.sql` | PostgreSQL 方言的历史迁移；SQLite 迁移器不读取该目录 | 保留其历史用途或归档；SQLite 变更应添加到 `database/sqlite/migrations/` |
| `source/package-lock.json` 中的 `postgres` | 仍有平台依赖树中的传递依赖记录；没有活动服务端 PostgreSQL 驱动导入 | 后续做干净依赖安装并检查 `npm explain postgres` / `npm ls postgres`，确认依赖来源后再清锁 |
| 客户端 `@lark-apaas/client-toolkit` 调用 | 前端仍用部分日志、文件存储或组件能力 | 和 PostgreSQL 清理分开审计；不要把前端工具包引用误判成数据库连接 |
| 旧 PostgreSQL 数据 | 当前应用没有从旧服务导入历史数据的工具 | 若旧库有需要保留的业务数据，先确定字段映射、导入顺序和验收方法 |

## SQLite 与同步范围

当前阶段可以验证单机 SQLite 服务启动、业务 API 和本地页面。它还不是完整交付：`LocalPersistenceService` 尚未接入全部业务写事务，P2P 同步、冲突处理、完整审计投递、可靠快照恢复和 Windows EXE 打包仍待完成。后续验收不能把这些未实现能力算作已完成。

本地构建命令（在 `source/` 目录运行）：

```powershell
npm.cmd run type:check
npm.cmd run build:server
npm.cmd run build:client
```

受密码保护的本地入口使用 `npm.cmd start`；仅本机开发体验使用 `npm.cmd run start:local-test`。这些入口都不需要 Docker 或 PostgreSQL 服务。

## 基线检查脚本

根目录的 `check-cleanup-baseline.cjs` 原本把改动文件映射到 `local-demo/runtime/`，用于和旧副本比较类型诊断。旧副本删除后，这个基线已不存在，保留该脚本会产生错误结果，因此已删除脚本和对应的旧输出日志。当前代码验证使用 `source/` 内的 `npm.cmd run type:check`。
