# 说书人手札 · 魔典联动记录仪 (`browser-bridge`)

本目录包含 `botcgrimoire.top`（`limpy01/townsquare` v3.3.1）的实时采集端，提供两种运行方式：

1. **Chrome / Edge 浏览器扩展（推荐）**：同时支持「同机直连」和「6 位配对码」两种模式。
2. **油猴脚本（Tampermonkey）**：通过 6 位配对码连接手札服务器，适合快速安装或跨设备使用。

> 旁观者安全保护：当魔典处于旁观者模式（`isSpectator === true`）时，采集器与油猴角标会自动静默休眠，不会采集或上传任何数据。

## 一、构建产物

在仓库根目录执行：

```bash
node browser-bridge/build.mjs
```

构建产物位置：

- Chrome / Edge 扩展目录：`browser-bridge/dist/extension/`
- 油猴脚本单文件：`browser-bridge/dist/botc-grimoire-bridge.user.js`

运行核心逻辑单元测试：

```bash
node --test browser-bridge/src/probeCore.test.ts
```

## 二、安装与使用

### 方式 A：加载 Chrome / Edge 扩展

1. 打开浏览器扩展管理页（Chrome 访问 `chrome://extensions/`，Edge 访问 `edge://extensions/`）。
2. 开启右上角的 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择本仓库中的 `browser-bridge/dist/extension` 文件夹。
4. 建议将「说书人手札 · 魔典联动记录仪」固定到工具栏，方便开局点击。

### 方式 B：安装油猴脚本（Tampermonkey）

- **在线/本地一键安装**：启动手札服务后，在浏览器打开 `/bridge/botc-grimoire-bridge.user.js`，Tampermonkey 会自动弹出安装界面。
- **手动安装**：在 Tampermonkey 中新建脚本，将 `browser-bridge/dist/botc-grimoire-bridge.user.js` 的全部内容粘贴保存。

## 三、真实魔典联动测试步骤

### 1. 同机直连（仅浏览器扩展，无需配对码）

1. 在同一浏览器中分别打开：
   - 魔典页面 `https://botcgrimoire.top/`（以说书人身份进入并排好座位）
   - 说书人手札页面（`http://127.0.0.1:3010/` 或 `https://botc-replayer.top/`）
2. 在手札中点击「魔典联动」，选择 **连接已打开的魔典**（或点击扩展弹窗中的 **同机直连 -> 连接同机手札**）。
3. 扩展会自动触发一次开局快照同步；如需重新同步当前魔典，点击扩展弹窗中的 **立即同步当前魔典（开局快照）**。

### 2. 6 位配对码（浏览器扩展 / 油猴脚本通用，支持跨设备）

1. 在说书人手札中打开「魔典联动」，生成 6 位配对码。
2. 在扩展弹窗切换到 **6 位配对码**（或在魔典右下角展开油猴角标）：
   - 选择目标服务器（`http://127.0.0.1:3010` 或 `https://botc-replayer.top`）。
   - 输入 6 位配对码，点击 **连接**。
3. 配对成功后会自动发送开局快照。之后魔典中的以下操作会实时同步到手札：
   - 切换夜晚 / 白天
   - 提名投票记录（睁眼 / 闭眼、处决 / 流放）
   - 处决标记变动
   - 座位角色、生死状态与提示标记变动
   - 说书人与玩家的私聊记录（自动过滤 `[亡魂][...]` 镜像消息）

## 四、常见问题

- **提示“当前魔典处于旁观者模式”**：请确认在 `botcgrimoire.top` 中你是说书人而非玩家/旁观者。
- **扩展提示无法与魔典页面通信**：安装或重载扩展后，刷新一次 `botcgrimoire.top` 与说书人手札页面即可。
- **油猴脚本连接本地 `127.0.0.1:3010` 弹出跨域提示**：在 Tampermonkey 的 `@connect` 权限弹窗中点击 **始终允许域名**。
