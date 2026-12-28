# 库存系统本地演示

Windows 安装 Node.js 22 或以上和 Docker Desktop，启动 Docker Desktop 后双击同目录的 `start.cmd`。首次运行需要联网下载公开 npm 依赖和 PostgreSQL 16 镜像。终端内显示 Nest 服务已启动后，访问 http://127.0.0.1:8082 。保留终端窗口。

启动时从相邻的 `../source` 复制 React 页面、Nest 业务模块和共享类型到 `runtime`，在这个副本中使用本地适配器。服务仅监听本机。前后端共用端口 8082，数据库为 56437。

本地演示需要登录：账号 `admin`，密码 `admin`。可通过环境变量 `LOCAL_DEMO_ACCOUNT` 和 `LOCAL_DEMO_PASSWORD` 覆盖默认凭据（旧变量 `LOCAL_DEMO_EMAIL` 仍兼容）；本地 API 使用 HttpOnly 签名会话 cookie，未登录请求会被拒绝。正式平台环境使用平台 SSO。

首次启动后端时，按 Drizzle 表定义建表并在同一事务中导入相邻 `../mock-data` 的 JSON。后续启动复用 Docker 卷里的数据。用 Ctrl+C 停止前后端，然后在本目录执行 `docker compose stop` 可关闭数据库。再次运行 `start.cmd` 即可恢复。

建议打开货品列表，记录一个商品的库存，再分别做一次入库和出库，刷新货品详情检查数量。历史趋势按快照日期展示。历史附件文件未随快照提供。飞书、邮件投递、云存储及平台自动化调度需要各自的外部服务。
