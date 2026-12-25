# 说书人手札（Storyteller's Folio）

Blood on the Clocktower（血染钟楼）说书人复盘、对局日志、动态回放与数据统计平台，支持中英双语、本地离线优先与自托管云同步。

- 自托管完整版：[https://botc-replayer.top](https://botc-replayer.top)（账号云同步、公开复盘广场、全站统计、分享页、公告与独立管理后台）
- 静态托管镜像：[https://botc-replay-player.vercel.app](https://botc-replay-player.vercel.app)（纯前端离线可用，数据保存在浏览器 IndexedDB）
- 代码仓库：[`TKinside/BOTC-Replay-Player`](https://github.com/TKinside/BOTC-Replay-Player)

## 核心功能

- **魔典与对局记录**：内置 6 套剧本（暗流涌动、黯月初升、梦殒春宵、无上愉悦、窃窃私语及含全部 205 个官方角色的「全角色合集」），支持导入 Townsquare Script JSON 与魔典状态；全部 205 个官方角色（含华灯初上、山雨欲来及戏子/禁卫军改版）校准快捷记录与夜序，并支持私货角色自动推导与自定义快捷动作。支持醉酒/中毒/疯狂与自定义状态同步、认知覆盖（酒鬼/疯子等真假角色视图）、角色与阵营中途转变、获能/失能、单局成就颁奖与速记条。
- **动态回放与导出**：支持全知 / 隐藏身份双视角回放、圆桌指向动态气泡、纯净圆桌聚焦模式与多倍速控制；内置 Canvas 2D 双语复盘长图导出（含恶魔伪装条、成就荣誉墙与服务端安全图片代理）以及离线 MP4 / WebM 复盘视频导出（优先 WebCodecs H.264，自动降级 MediaRecorder）。
- **AI 截图批量导入（`/import`）**：支持 BYOK（自填 OpenAI 兼容 / Google Gemini 等视觉模型接口），提供长图切片、自动匹配或拼装剧本、限流退避队列与「快速复核」逐局入库。
- **公开复盘与对局统计**：`/public` 支持按说书人书册与时间轴编年浏览公开对局，提供收藏与筛选；`/stats` 提供个人统计与全站大榜（善恶胜率天平、剧本分布、角色胜率、说书人/玩家与成就统计）。
- **本地优先云同步与分享（自托管模式）**：IndexedDB 离线优先，登录后支持双向增量同步，含 10 版本历史快照、30 天回收站、加密/盲视分享页（`/s/:slug`）与个人主页（`/u/:handle`）。
- **独立管理后台与安卓管理壳**：脱离前台框架的 `/admin/*`「司书控制台」（运行总览、维护门禁、COS 自动热备与磁盘明细、富文本公告、意见反馈分拣、用户/分组/邀请码/分享风控，适配桌面与手机竖屏），配套极简 Kotlin + WebView 安卓壳 `android-admin/` 与 GitHub Actions 自动出包工作流。

## 技术栈

- **前端**：React 19、TypeScript、Vite 8、Tailwind CSS v4、Motion、i18next、ECharts、Tiptap、`idb`、`mp4-muxer`
- **服务端（自托管）**：Node.js（内置 `node:sqlite`）、Express 5、腾讯云 COS、Caddy / Docker Compose
- **质量保障**：Vitest、oxlint
- **移动端管理壳**：Kotlin + AndroidX WebView（Gradle Kotlin DSL）

## 本地开发与常用命令

```bash
npm install
npm run dev                 # Express + Vite 联调（默认 http://localhost:3000）
npm test                    # 运行 Vitest 单元测试
npm run lint                # 运行 oxlint 静态检查
npm run build               # 类型检查并构建生产包至 dist/
npm run preview             # 预览 dist/ 静态构建结果
npm run build:maintenance   # 生成维护兜底静态页
```

## 目录结构

```text
src/
  domain/          # 纯领域模型与核心状态归约
  application/     # 用例编排层
  ports/           # 持久化与导出端口定义
  registries/      # 角色快捷动作与规则注册表
  adapters/        # 剧本解析、图标解析、IndexedDB、长图/视频导出适配
  lib/             # 纯工具库（时间线、统计、回放节奏、导入解析等）
  i18n/            # 中英双语词典与语言切换
  ui/              # 页面、组件、动效与独立 /admin/* 控制台
server/            # Express 路由与 SQLite 仓储（账号、同步、社交、统计、管理、备份）
api/               # Serverless 托管适配接口（图片代理、视觉中转、能力探测等）
android-admin/     # 极简 Kotlin + WebView 安卓管理端壳工程
deploy/            # 服务器初始化、Caddy 配置与维护页模板
docs/              # 静态托管与自托管部署文档
public/            # 静态资源、示例剧本 JSON 与本地角色图标目录
scripts/           # 密码哈希、官方数据同步与维护页构建脚本
```

## 部署与配套文档

- **自托管部署（Docker Compose + Caddy + SQLite + COS）**：[`docs/self-host.md`](docs/self-host.md) 与 [`.env.example`](.env.example)
- **纯静态托管（Vercel / GitHub Pages / Cloudflare Pages）**：[`docs/deploy.md`](docs/deploy.md)
- **专用安卓管理端构建与签名**：[`android-admin/README.md`](android-admin/README.md)
- **样例剧本 JSON**：[`public/samples/custom-script.sample.json`](public/samples/custom-script.sample.json)

## 角色图标与声明

角色图标优先通过带 SSRF 与魔数校验的服务端 `/api/image-proxy` 加载 Script JSON 的 `image` URL；加载失败时依次回退至 [`public/icons/roles/`](public/icons/roles/) 本地资源包（按官方 role id 命名，说明见该目录 README）与阵营色占位。默认不捆绑官方美术资源，再分发前请确认相关许可。

本项目为 Blood on the Clocktower 非官方粉丝工具，与 The Pandemonium Institute 无隶属关系。
