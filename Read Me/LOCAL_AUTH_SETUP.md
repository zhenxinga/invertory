# 本地启动与登录配置

Nest 现在由本地启动入口配置，不再调用平台的 `PlatformModule` 或 `configureApp()`。应用使用签名的 HttpOnly Cookie 建立登录会话，业务 API 由本地守卫检查登录状态和控制器声明的角色。

## 配置项

| 环境变量 | 默认值 | 用途 |
| --- | --- | --- |
| `LOCAL_BIND_HOST` | `127.0.0.1` | HTTP 服务监听地址。需要局域网访问时再显式设置为 `0.0.0.0`。 |
| `LOCAL_BIND_PORT` | `3000` | HTTP 服务端口；也兼容旧变量 `SERVER_HOST` 和 `SERVER_PORT`。 |
| `LOCAL_AUTH_ACCOUNT` | `admin` | 本地登录账号。 |
| `LOCAL_AUTH_PASSWORD` | 开发模式为 `admin`；生产模式必填 | 本地登录密码。部署时应设置为每台电脑独立的强密码。可放在 `.env` 中。 |
| `LOCAL_AUTH_USER_NAME` | `本地管理员` | 页面显示及业务记录使用的操作人名称。 |
| `LOCAL_AUTH_ROLES` | `role_admin,role_operator,role_kefu,role_guest` | 逗号分隔的本地账号角色。允许值为 `role_admin`、`role_operator`、`role_kefu`、`role_guest`。 |
| `LOCAL_AUTH_SESSION_SECRET` | 自动生成并持久保存 | 可选的会话签名密钥。未设置时保存到数据目录下的 `auth-session.key`。 |
| `LOCAL_AUTH_COOKIE_SECURE` | 未启用 | 仅在 HTTPS 部署时设置为 `true`。 |
| `INVENTORY_DATA_DIR` | Windows `%LOCALAPPDATA%\InventoryDemo` | SQLite 数据和自动生成的会话密钥目录。 |
| `LOCAL_CLIENT_DIR` | `dist/client` | 前端构建文件目录。 |

启动器会依次读取 `.env.local` 和 `.env`，PowerShell 进程中已经设置的环境变量优先。开发模式初次登录可使用 `admin` / `admin`。生产启动必须先设置 `LOCAL_AUTH_PASSWORD`。修改账号或密码后，已有会话仍会在到期前有效；需要立即撤销全部会话时，重置 `LOCAL_AUTH_SESSION_SECRET` 或删除数据目录中的 `auth-session.key` 后重启。

## Windows PowerShell 开发启动

在 `source` 目录运行：

```powershell
$env:NODE_ENV = 'development'
$env:LOCAL_BIND_HOST = '127.0.0.1'
$env:LOCAL_BIND_PORT = '3000'
$env:LOCAL_AUTH_ACCOUNT = 'admin'
$env:LOCAL_AUTH_PASSWORD = 'admin'
$env:INVENTORY_DATA_DIR = "$env:LOCALAPPDATA\InventoryDemo"
npx.cmd nest start
```

先构建前端后，浏览器访问 `http://127.0.0.1:3000/login`。服务端继续提供 `/api/local-auth/login`、`/api/local-auth/session` 和 `/api/local-auth/logout`。

生产启动入口可在 PowerShell 中这样运行；`npm start` 会强制生产模式，因此必须配置密码：

```powershell
$env:LOCAL_AUTH_ACCOUNT = 'admin'
$env:LOCAL_AUTH_PASSWORD = '请替换成每台电脑的强密码'
$env:LOCAL_BIND_HOST = '127.0.0.1'
$env:LOCAL_BIND_PORT = '3000'
npm.cmd start
```

## 权限规则

控制器上的 `@NeedLogin()` 要求有效 Cookie；`@CanRole([...])` 要求已登录账号至少具有一个列出的角色。角色检查发生在 API 服务端。登录 Cookie 为 HttpOnly、SameSite=Strict，默认有效期八小时。
