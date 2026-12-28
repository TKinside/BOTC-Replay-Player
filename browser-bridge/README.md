# 说书人手札 · 魔典联动记录仪 (`browser-bridge`)

本目录包含 `botcgrimoire.top`（`limpy01/townsquare` v3.3.1）的实时采集端与带局联动扩展（当前扩展版本 `0.7.0`，油猴脚本版本 `0.3.0`），提供两种运行方式：

1. **Chrome / Edge 浏览器扩展（推荐）**：同时支持「同机直连」和「6 位配对码」两种模式，内置魔典左侧发令台与浏览器右侧边栏。
2. **油猴脚本（Tampermonkey）**：通过 6 位配对码连接手札服务器，适合快速安装或跨设备使用。

> 旁观者安全保护：当魔典处于旁观者模式（`isSpectator === true`）时，采集器、私聊通道与油猴角标会自动静默休眠，不会采集、发送或上传任何数据。

## 一、v0.7.0 架构与稳定性设计

### 1. 单一版本源（Single-Source Version）

所有运行期与打包产物版本号统一维护在 `browser-bridge/src/extension/version.ts`：

- `EXTENSION_VERSION`（当前 `0.7.0`）：被 `background.ts`、`folioContent.ts`、`grimoireMainProbe.ts`、`popup.ts` 直接导入。
- `USERSCRIPT_VERSION`（当前 `0.3.0`）：控制油猴脚本 `@version` 元数据。
- 执行 `node browser-bridge/build.mjs` 时，构建脚本会自动把版本号同步到 `manifest.json`、`popup.html`、`使用说明.txt` 与 `botc-grimoire-bridge.user.js`，防止版本漂移。

### 2. 快照完整剧本回退（`probeCore.ts`）

- `serializeTownsquareSnapshot(state, getters)` 在非官方剧本（`!edition.isOfficial`）下，若 `getters.customRolesStripped` 为空或不是非空数组，自动回退读取 `state.roles`（同时兼容 Vuex 的 `Map` 与 `Array` 形态）。
- 若某个座位的 `player.role` 携带未收录在 `roles` 中的自定义角色完整定义（或仅收录了裸 ID），序列化器会自动补齐到 `roles` 数组（官方剧本下则在对应 `players[].role` 保留完整自定义对象），确保手札无需本地剧本 JSON 即可重建角色。

### 3. MV3 Service Worker 休眠恢复与多标签页锁定（`background.ts` / `folioContent.ts`）

- `boundGrimoireTabId`、`boundFolioTabId` 以及有界 `pausedDirectQueue`（上限 `MAX_PENDING_QUEUE = 300`）均持久化在 `chrome.storage.session`，Service Worker 休眠唤醒后不丢失暂停期间积压的直连事件，也不会误切到其他魔典标签页。
- 手札标签页发起 `folio_direct_connect` 或在已连接状态下发起 `folio_ping` 时，连接会锁定到对应手札标签页（仅当已锁定标签页被关闭时回退到其他已打开手札标签页），杜绝多开手札串线。
- 已连接的手札页面刷新后，`folio_ping` 会自动重发 `extension_hello` + `grimoire_status` + `direct_connected`，页面无需手动断开重连即可无感接回。

## 二、构建与测试

在仓库根目录执行（Windows PowerShell 5.1 请确保 `E:\nodejs` 在 `PATH` 中）：

```bash
node browser-bridge/build.mjs
```

构建产物位置：

- Chrome / Edge 扩展目录：`browser-bridge/dist/extension/`
- 可分发扩展压缩包：`browser-bridge/dist/botc-grimoire-bridge-extension.zip`（内含 `manifest.json`、编译产物与玩家向 `使用说明.txt`）
- 油猴脚本单文件：`browser-bridge/dist/botc-grimoire-bridge.user.js`

运行核心逻辑单元测试：

```bash
node --test browser-bridge/src/probeCore.test.ts
```

## 三、安装与使用

### 方式 A：加载 Chrome / Edge 扩展

1. 下载并解压 `botc-grimoire-bridge-extension.zip`（或直接使用本仓库的 `browser-bridge/dist/extension` 目录），压缩包内已附带玩家向 `使用说明.txt`。
2. 打开浏览器扩展管理页（Chrome 访问 `chrome://extensions/`，Edge 访问 `edge://extensions/`）。
3. 开启 **开发者模式**。
4. 点击 **加载已解压的扩展程序**，选择解压后的扩展目录。
5. 建议将「说书人手札 · 魔典联动记录仪」固定到工具栏，安装或重载扩展后分别刷新一次魔典页面与手札页面。

### 方式 B：安装油猴脚本（Tampermonkey）

- **在线/本地一键安装**：启动手札服务后，在浏览器打开 `/bridge/botc-grimoire-bridge.user.js`，Tampermonkey 会自动弹出安装界面。
- **手动安装**：在 Tampermonkey 中新建脚本，将 `browser-bridge/dist/botc-grimoire-bridge.user.js` 的全部内容粘贴保存。

## 四、联动模式说明

### 1. 同机直连（仅浏览器扩展，无需配对码）

1. 在同一浏览器中分别打开：
   - 魔典页面 `https://botcgrimoire.top/`（以说书人身份进入并排好座位）
   - 说书人手札页面（`http://127.0.0.1:3010/` 或 `https://botc-replayer.top/`）
2. 在手札中点击「魔典联动」，选择 **连接已打开的魔典**（或点击扩展弹窗中的 **同机直连 -> 连接同机手札**）。
3. 连接后自动触发开局快照同步，并启用魔典左侧发令台；如需展开右侧完整边栏，点击扩展弹窗中的 **打开侧边栏发令台**。

### 2. 6 位配对码（浏览器扩展 / 油猴脚本通用，支持跨设备）

1. 在说书人手札中打开「魔典联动」，生成 6 位配对码。
2. 在扩展弹窗切换到 **6 位配对码**（或在魔典右下角展开油猴角标）：
   - 选择目标服务器（`http://127.0.0.1:3010` 或 `https://botc-replayer.top`）。
   - 输入 6 位配对码，点击 **连接**。
3. 配对成功后自动发送开局快照，后续日夜切换、提名投票、处决标记、座位与提示标记变动、私聊记录（自动过滤 `[亡魂][...]` 镜像与群聊系统通知）会实时同步到手札。

## 五、常见问题排查

- **手札提示未检测到扩展**：确认扩展已在 `chrome://extensions/` 或 `edge://extensions/` 中启用，安装/更新后刷新一次手札页与魔典页。
- **提示“当前魔典处于旁观者模式”**：请确认在 `botcgrimoire.top` 中你是说书人而非玩家或旁观者。
- **同时开了多个魔典或手札标签页**：连接会自动锁定当前那一对标签页避免串线；如需切换到其他标签页，先断开后再在目标页面连接。
- **刷新手札页面后状态恢复**：同机直连状态下刷新已锁定的手札页面，扩展会在 `folio_ping` 时自动接回连接并同步最新魔典状态，无需手动重连。
- **扩展暂停同步期间的操作**：暂停同步期间的事件会持久化暂存在会话存储中（最多 300 条），恢复同步后按顺序补发。
- **油猴脚本连接本地 `127.0.0.1:3010` 弹出跨域提示**：在 Tampermonkey 的 `@connect` 权限弹窗中点击 **始终允许域名**。
