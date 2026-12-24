# 腾讯云广州服务器自托管部署指南 — 说书人手札

本文档面向 **腾讯云轻量应用服务器（广州 · Ubuntu 24.04 LTS · 4核4G 3M）** 的 Docker Compose 部署方案，并覆盖 **ICP 备案前内测** 与 **备案通过后 HTTPS 正式上线** 的完整切换流程。

> 纯静态托管部署见 [`deploy.md`](./deploy.md)；纯静态环境下前台自动隐藏公告入口与管理员后台，现有复盘功能不受影响。

---

## 一、迁移阶段总览

1. **阶段 0（备案前准备）**：老用户在 Vercel 地址打开「设置 → 本地数据与备份管理」导出 `.json` 备份；按大陆 ICP 备案要求，提交审核前在 DNS/Vercel 暂停待备案域名 `botc-replayer.top` 的解析访问（`botc-replay-player.vercel.app` 不受影响）。
2. **阶段 1（服务器预部署 & SSH 隧道内测）**：启用 `COMPOSE_PROFILES=staging`，公网不开放 80/443（不影响备案审核），仅绑定宿主机 `127.0.0.1:8080`，通过本地 SSH 隧道访问 `http://localhost:8080` 与 `/admin` 验收全流程。
3. **阶段 2（配置 GitHub Actions 自动部署）**：写入 SSH Secret 后，每次推送 `main` 自动跑单测并 `rsync` 更新服务器容器。
4. **阶段 3（备案通过切换上线）**：配置 `@` 与 `www` 的 A 记录指向服务器公网 IP，将 `.env` 切换为 `COMPOSE_PROFILES=prod` 并填好 `ICP_BEIAN`（删掉 `COOKIE_SECURE=false`），一条命令完成 HTTPS 证书签发、`www` → 裸域 `301` 跳转与页脚备案号展示。

---

## 二、服务器首次初始化（SSH 登录 Ubuntu 24.04 执行）

### 1. 安装 Docker、国内镜像源与目录权限

> **国内服务器网络提示**：广州等大陆轻量服务器直连 `git clone https://github.com/...` 容易遇到 `GnuTLS recv error (-110)` TLS 中断。推荐先在服务器创建目标目录并安装 Docker/国内镜像源，再直接通过下文「三、配置 GitHub Actions 推送自动部署」由海外 Runner 经 `rsync` 推送代码（如果服务器能直连 GitHub，也可先 `git clone` 后运行 `deploy/bootstrap-ubuntu.sh`）。

```bash
# 推荐初始化目录与 Docker 环境（不依赖直连 GitHub）
sudo mkdir -p /opt/botc-replay-player && sudo chown ubuntu:ubuntu /opt/botc-replay-player
sudo mkdir -p /opt/botc-replay-player/data/uploads && sudo chown -R 1000:1000 /opt/botc-replay-player/data
```

如果服务器可正常直连 GitHub，或已通过 Actions 同步完仓库文件，也可直接执行仓库内置的一键脚本：

```bash
git clone https://github.com/TKinside/BOTC-Replay-Player.git /opt/botc-replay-player
cd /opt/botc-replay-player
sudo bash deploy/bootstrap-ubuntu.sh
newgrp docker
```

### 2. 配置 `.env` 并生成管理员密码哈希

```bash
cd /opt/botc-replay-player
cp .env.example .env

# 使用 Node 容器生成 scrypt 密码哈希（替换你的后台管理员密码）
docker run --rm -i node:24-alpine node -e "
const crypto = require('node:crypto');
const pwd = process.argv[1];
const salt = crypto.randomBytes(16).toString('hex');
const key = crypto.scryptSync(pwd, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 32*1024*1024 });
console.log('scrypt\$16384\$8\$1\$' + salt + '\$' + key.toString('hex'));
" "替换成你的高强度管理员密码"
```

编辑 `.env`（例如 `nano .env`）：

```env
COMPOSE_PROFILES=staging
ADMIN_PASSWORD_HASH='粘贴上面输出的 scrypt$... 字符串'
COOKIE_SECURE=false
ICP_BEIAN=
NPM_REGISTRY=https://registry.npmmirror.com
```

> **重要提示**：Docker Compose v2 会把 `.env` 里未加引号的 `$16384`、`$8`、`$1` 解析为环境变量插值而损坏哈希，**务必使用单引号 `'scrypt$...'` 包裹**（不要使用双引号）。启动后可执行以下命令核对容器内是否完整读取（应输出 `scrypt$16384$8$1$...`）：
> ```bash
> docker compose exec app node -e "console.log(process.env.ADMIN_PASSWORD_HASH?.slice(0, 20))"
> ```

### 3. 启动容器并经 SSH 隧道本地验收

```bash
cd /opt/botc-replay-player
docker compose up -d --build
docker compose ps
```

在**本地电脑**新开一个终端建立端口转发隧道：

```bash
ssh -N -L 8080:127.0.0.1:8080 ubuntu@你的服务器公网IP
```

随后在本地浏览器打开：
- 前台：`http://localhost:8080`
- 公告管理后台：`http://localhost:8080/admin`（使用上面设置的密码登录、发测试公告、传图验证）

验收期间公网 `80`/`443` 端口保持未占用状态，完全不影响工信部/管局备案核验。

---

## 三、配置 GitHub Actions 推送自动部署

仓库已内置 [`.github/workflows/deploy-tencent.yml`](../.github/workflows/deploy-tencent.yml)。

1. 生成专用部署密钥（在本地或服务器执行，私钥不落盘到仓库）：
   ```bash
   ssh-keygen -t ed25519 -C "github-actions-deploy" -f ~/.ssh/botc_deploy_ed25519 -N ""
   cat ~/.ssh/botc_deploy_ed25519.pub >> ~/.ssh/authorized_keys
   cat ~/.ssh/botc_deploy_ed25519   # 复制私钥全文
   ```
2. 打开 GitHub 仓库 **Settings → Secrets and variables → Actions → New repository secret**，添加：

| Secret 名称 | 必填 | 示例 / 说明 |
|---|---|---|
| `TENCENT_SSH_HOST` | 是 | 服务器公网 IP |
| `TENCENT_SSH_KEY` | 是 | 上一步生成的完整 Ed25519 私钥 |
| `TENCENT_SSH_USER` | 否 | 默认 `ubuntu` |
| `TENCENT_SSH_PORT` | 否 | 默认 `22` |
| `TENCENT_DEPLOY_DIR` | 否 | 默认 `/opt/botc-replay-player` |

未配置 `TENCENT_SSH_HOST` 与 `TENCENT_SSH_KEY` 时，workflow 仍会自动跑通 `test`/`lint`/`build` 并友好跳过远端发布；配置完成后，每次推 `main` 即会自动 `rsync`（保留服务器 `./data` 与 `.env`）并重建上线。

---

## 四、备案通过后切换正式上线（HTTPS + 301 + 备案号）

1. **放行腾讯云防火墙 / 安全组**：在腾讯云控制台轻量应用服务器「防火墙」放行 **TCP 80**、**TCP 443**、**UDP 443（HTTP/3）**。
2. **配置 DNS 解析**：添加两条 A 记录指向腾讯云服务器公网 IP：
   - 主机记录 `@` → `botc-replayer.top`
   - 主机记录 `www` → `www.botc-replayer.top`（Caddy 将自动 301 跳转至 `https://botc-replayer.top`，防止 IndexedDB 在双域名间分裂）
3. **修改服务器 `.env` 并切换至 `prod` profile**：
   ```env
   COMPOSE_PROFILES=prod
   ADMIN_PASSWORD_HASH=保持不变
   ALLOWED_ORIGIN=https://botc-replayer.top
   ICP_BEIAN=粤ICP备XXXXXXXX号-1
   # 如有公安备案可填：
   # MPS_BEIAN=粤公网安备XXXXXXXXXXXXXX号
   # MPS_BEIAN_CODE=440100XXXXXXXX
   ```
   > 注意移除或注释掉 `COOKIE_SECURE=false`，让后台会话 Cookie 自动强制开启 `Secure` 仅经 HTTPS 传输。
4. **热切换生效**：
   ```bash
   cd /opt/botc-replay-player
   docker compose --profile staging stop caddy-staging || true
   docker compose up -d --remove-orphans
   ```
   Caddy 会在几秒内自动申请 Let's Encrypt 证书；访问 `https://botc-replayer.top` 即可验证全站 HTTPS、`zstd/gzip` 压缩与页脚合规备案号。

---

## 五、数据备份与常用运维命令

持久化数据全部保存在 `/opt/botc-replay-player/data`：
- `data/botc.sqlite`：公告与后台会话数据库（WAL 模式）
- `data/uploads/`：公告配图

### 在线安全备份

配置 `.env` 中的 `COS_REGION`、`COS_BACKUP_BUCKET`、`COS_SECRET_ID`、`COS_SECRET_KEY` 后，服务端会每天北京时间凌晨 4:00 自动执行 `VACUUM INTO` 热备并 `gzip` 压缩上传至 COS `sqlite/` 目录；也可在 `/admin` 的「账号与备份」页签一键手动触发。

手工本地备份命令：

```bash
BACKUP_DIR="/var/backups/botc-$(date +%F)"
mkdir -p "$BACKUP_DIR"
sqlite3 /opt/botc-replay-player/data/botc.sqlite ".backup '$BACKUP_DIR/botc.sqlite'"
cp -a /opt/botc-replay-player/data/uploads "$BACKUP_DIR/uploads"
```

### 常用容器排查

```bash
cd /opt/botc-replay-player
docker compose ps
docker compose logs -f --tail=100 app
docker compose logs -f --tail=100 caddy-prod
```

---

## 六、维护模式与宕机兜底页

站点维护分为两层：

1. **宕机兜底页（`deploy/maintenance.html`）**：当 `app` 容器停止或重建（返回 502/503/504）时，Caddy 自动对网页请求返回静态维护页（状态码 503、`Cache-Control: no-store`），对 `/api/*` 返回 `{"error":"服务暂时不可用，正在维护","code":"maintenance"}`。页面每 20 秒探测一次 `/api/health`，恢复后自动刷新。
   - 重新生成静态页：`npm run build:maintenance`（修改 `MaintenanceOrrery` 或 `renderMaintenancePage.tsx` 后需执行并提交更新后的 `deploy/maintenance.html`）。
   - Caddy 使用目录挂载（`./deploy:/etc/caddy/site:ro`），避免 `rsync` 替换文件后单文件挂载失步。
2. **手动维护模式（`/admin` → 概览页顶部）**：状态保存在 SQLite `site_settings.maintenance_mode`，即时生效无需重启。开启后：
   - 除 `/api/health`、`/api/capabilities`、`/api/announcements`、`/api/image-proxy`、`/api/vision-proxy` 及 `/api/admin/*` 外，所有 `/api/*` 返回 503（带 `Retry-After`）。
   - 持有有效管理员会话（`botc_admin_session`）的请求不受拦截。
   - 普通用户首次进入时弹出全屏维护说明，关闭后顶部常驻维护横幅，本机复盘记录仍可正常使用；维护结束后前端会在 60 秒内（或切回标签页时）自动恢复并补传待同步改动。

### 兜底页实测命令

部署完成后，可在服务器上临时停止并恢复 `app` 容器以验证兜底页效果：

```bash
cd /opt/botc-replay-player
docker compose stop app
# 打开 https://botc-replayer.top 确认显示维护页，/api/sync/bootstrap 返回 503
docker compose start app
```
