# 司书控制台 Android 壳工程

极简 Kotlin + WebView 专用管理端壳，直连 `https://botc-replayer.top/admin`。

- **包名**：`top.botcreplayer.admin`
- **最低系统**：Android 8.0（API 26）
- **权限**：仅 `INTERNET` 与 `ACCESS_NETWORK_STATE`
- **内置特性**：羊皮纸状态栏/导航栏与铜版图标、7 天会话 Cookie 持久化、公告图片文件选择、系统返回键（优先网页后退、顶层双击退出）、下拉刷新与断网重试页。
- **零密钥**：工程内不包含任何密码或私钥。

## 云端自动出包（GitHub Actions）

工作流文件位于 `.github/workflows/build-admin-apk.yml`，仅在手动触发或改动 `android-admin/**` 时运行，不影响日常网页部署速度。

### 配置长期签名（推荐，升级可覆盖安装并保留登录态）

在任意装有 JDK 的环境中生成一次长期签名证书（**请妥善离线备份，勿提交进 Git**）：

```bash
keytool -genkeypair -v \
  -keystore archivist-console.jks \
  -alias archivist \
  -keyalg RSA -keysize 2048 -validity 10000
```

将其转为单行 Base64：

- Linux / macOS：`base64 -w 0 archivist-console.jks`（macOS 可用 `base64 -i archivist-console.jks | tr -d '\n'`）
- Windows PowerShell：`[Convert]::ToBase64String([IO.File]::ReadAllBytes("archivist-console.jks"))`

打开 GitHub 仓库 `Settings -> Secrets and variables -> Actions`，新增以下 4 项 Secret：

| Secret 名称 | 内容 |
| :--- | :--- |
| `ANDROID_KEYSTORE_B64` | 上一步得到的单行 Base64 字符串 |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore 密码 |
| `ANDROID_KEY_ALIAS` | 证书别名（示例为 `archivist`） |
| `ANDROID_KEY_PASSWORD` | 私钥密码 |

### 下载 APK

1. 进入 GitHub 仓库 **Actions** 页面，选择 **Build Admin Android APK**。
2. 点击 **Run workflow**（可按需填写版本号与递增 `version_code`）。
3. 构建完成后在页面底部 **Artifacts** 下载 `archivist-console-android-apk`。

未配置上述 4 项 Secrets 时，工作流会自动回退编译 **Debug APK**，便于先验证出包链路。
