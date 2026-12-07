# 自托管部署指南 — 《血染钟楼复盘器》

本文档说明如何在自己的 Linux 服务器上部署包含**公告系统与 `/admin` 后台**的完整版本。

> 若仅需纯静态站点（GitHub Pages / Cloudflare Pages / Vercel），见 [`deploy.md`](./deploy.md)；纯静态模式下前台自动隐藏公告入口，现有复盘功能不受影响。

## 1. 运行环境要求

- **Node.js**：推荐 **Node.js 22.18+ / 24+**（内置 `node:sqlite` 与原生 `.ts` 类型剥离支持，无需编译 C++ 原生插件；若使用 22.5 ~ 22.17 需通过 `tsx server.ts` 启动）。
- **磁盘目录**：需要一个可写目录（默认 `./data`，可通过 `DATA_DIR` 指定）存放 SQLite 数据库与上传配图。
- **域名与备案**：若使用中国大陆服务器并通过域名对外提供 Web 服务，需完成域名 ICP 备案后方可开放 80/443 端口访问。

## 2. 构建与初始化

```bash
# 1. 拉取代码并安装依赖
npm install

# 2. 构建前端生产包（输出至 dist/）
npm run build

# 3. 生成管理员密码哈希（支持交互输入或 --stdin）
node scripts/hashAdminPassword.mjs
# 输出示例：ADMIN_PASSWORD_HASH=scrypt$16384$8$1$...
```

## 3. 环境变量说明

| 变量名 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `ADMIN_PASSWORD_HASH` | 是（启用后台时） | 无 | 由 `scripts/hashAdminPassword.mjs` 生成的 `scrypt$...` 密码哈希 |
| `PORT` | 否 | `3000` | Express 监听端口 |
| `NODE_ENV` | 建议 `production` | 无 | 设为 `production` 时托管 `dist/` 静态包并开启 `Secure` 会话 Cookie（需配合 HTTPS） |
| `DATA_DIR` | 否 | `<repo>/data` | 持久化目录，内含 `botc.sqlite` 与 `uploads/` |
| `TRUST_PROXY` | 反代时建议 `1` | 无 | 置于 Caddy / Nginx 反向代理后时设为 `1`，确保限流准确识别客户端真实 IP 与 `X-Forwarded-Host` |
| `ALLOWED_ORIGIN` | 否 | 校验请求 `Host` | 逗号分隔的允许来源白名单，例如 `https://botc.example.com` |

> [!IMPORTANT]
> 当 `NODE_ENV=production` 时，会话 Cookie 会附带 `Secure` 标记，浏览器仅在 **HTTPS**（或 `localhost`）下回传该 Cookie。因此生产环境请务必在 Caddy / Nginx 后以 HTTPS 对外服务。

## 4. 进程守护配置

### 方案 A：systemd 服务（推荐）

创建 `/etc/systemd/system/botc-replay.service`：

```ini
[Unit]
Description=BOTC Replay Player Server
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/opt/botc-replay-player
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=TRUST_PROXY=1
Environment=DATA_DIR=/var/lib/botc-replay-data
EnvironmentFile=/etc/botc-replay/env
ExecStart=/usr/bin/node server.ts
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

将 `ADMIN_PASSWORD_HASH=...`（以及可选 `ALLOWED_ORIGIN=https://botc.example.com`）写入 `/etc/botc-replay/env`（权限 `0600`），然后启用：

```bash
sudo mkdir -p /var/lib/botc-replay-data && sudo chown -R www-data:www-data /var/lib/botc-replay-data
sudo systemctl daemon-reload
sudo systemctl enable --now botc-replay
```

### 方案 B：PM2

```js
// ecosystem.config.cjs
module.exports = {
  apps: [
    {
      name: 'botc-replay',
      script: 'server.ts',
      interpreter: 'node',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
        TRUST_PROXY: '1',
        DATA_DIR: '/var/lib/botc-replay-data',
        ADMIN_PASSWORD_HASH: 'scrypt$...',
      },
    },
  ],
}
```

## 5. Caddy HTTPS 反向代理示例

`/etc/caddy/Caddyfile`：

```caddy
botc.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3000
}
```

Caddy 会自动签发并续期 Let's Encrypt TLS 证书，并自动透传 `Host`、`X-Forwarded-Host` 与 `X-Forwarded-For`。

## 6. 数据备份与迁移

持久化数据全部位于 `DATA_DIR`（默认 `./data`）下：

- `botc.sqlite`：公告条目与后台会话（WAL 模式）
- `uploads/`：公告配图文件

建议使用 `sqlite3` 的 `.backup` 命令在线快照数据库，再连同 `uploads/` 打包归档：

```bash
BACKUP_DIR="/var/backups/botc-$(date +%F)"
mkdir -p "$BACKUP_DIR"
sqlite3 /var/lib/botc-replay-data/botc.sqlite ".backup '$BACKUP_DIR/botc.sqlite'"
cp -a /var/lib/botc-replay-data/uploads "$BACKUP_DIR/uploads"
```

迁移到新服务器时，停止服务并将 `botc.sqlite` 与 `uploads/` 复制回目标 `DATA_DIR` 目录即可。
