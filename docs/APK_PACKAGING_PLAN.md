# MoMo UNO 打包 Android APK 方案

> 状态：**已实施**（2027-01-02）。壳工程位于 `apk build/`，构建与签名说明见 `apk build/README.md`，安装包位于 `apk build/dist/`。
> 结论先行：**可以打成 APK**，形态是「Capacitor 原生壳 + WebView 加载已部署的 HTTPS 站点」，现有前后端代码无需改动；不能做成离线单机 APK。

---

## 1. 为什么能打、为什么只能这样打

| 判断维度 | 现状（已核对代码） | 对打包的影响 |
|---|---|---|
| 架构 | Next.js 16 App Router 全栈：`src/app/api/**` + `api/ws.ts`（Vercel Functions）+ Upstash Redis | 游戏规则、计时、UNO 审判、房间状态全在服务端，**离线无法游玩** |
| 接口调用 | `src/lib/client.ts` 的 `apiFetch()` 全部用相对路径 `/api/...`；`wsUrl()` 由 `window.location.host` 推导 | 只要 WebView 以远程站点为同源加载，API/WS **零改动** |
| 身份态 | `localStorage`（`momo_client_id` / `momo_player_id` / 昵称头像）+ HttpOnly Cookie（`momo_player`，生产 `secure: true`） | WebView 原生支持且持久化；要求站点必须是 HTTPS |
| 移动端适配 | `OrientationGate` 自动横屏（`layout-landscape` / CSS 旋转兜底）+ `viewportFit: cover` 安全区 | 壳内只需原生锁定横屏，页面直接进入横屏紧凑布局 |
| 弱网/断线 | WS 指数退避重连 + 全量快照 + 轮询降级 | 切后台/息屏回来能自行恢复，仍需真机验证 |
| PWA 资产 | **没有** `manifest`、Service Worker、`public/` 目录 | TWA 路线需补齐；Capacitor 路线不依赖 |

**一句话**：APK 是「入口 / 壳」，真正的服务仍在云端（Vercel + Upstash）。网站更新后 APK 无需重新发版。

---

## 2. 技术路线对比

| 方案 | 做法 | 优点 | 缺点 / 风险 | 结论 |
|---|---|---|---|---|
| **A. Capacitor 壳 + 远程 URL** | `@capacitor/core` + `@capacitor/android`；`server.url` 指向线上 HTTPS 域名；Gradle 出 APK | 改动最小（仅新增 `capacitor.config.ts` + `android/` + 图标资源）；用系统 WebView，国产 ROM 普遍可用；可锁横屏、拦返回键、沉浸式、屏幕常亮；可渐进加原生能力 | 依赖网络；旧 WebView 可能不兼容；首屏需联网加载 | ✅ **推荐** |
| B. TWA / Bubblewrap（PWA） | 补 manifest + SW + `/.well-known/assetlinks.json`，Bubblewrap 生成 TWA | 包体小、Chrome 渲染、可自动更新 | **强依赖 Chrome / Google Play 服务**，华为及部分国产 ROM 缺失或受限；需域名可控并配置签名指纹；还要补 PWA 资产 | ❌ 不推荐（用户主要在国内） |
| C. 把 Next.js 服务端塞进 APK | nodejs-mobile 等本地 Node 运行 `next start` | 理论可离线 | 包体 100MB+、耗电发热；Next 16 需要 Node 20+，nodejs-mobile 内核落后；**联机仍必须有公网服务器**，本地服务无意义 | ❌ 不推荐 |
| D. 静态前端打进 APK + 远程 API | `output: 'export'` 导出静态页进壳，API 指向远程 | 首屏略快 | 存在 API Routes + WS 无法直接静态导出，要拆工程；跨域 Cookie/CORS/WSS origin 全部要改；反正要联网，收益极小 | ❌ 不推荐 |
| E. 仅做 PWA（不发 APK） | 加 manifest，让用户「添加到主屏幕」 | 零原生工具链 | 不是 APK；国产浏览器支持参差；无法控制横屏/返回键 | 可作为附带产出，不满足需求 |

---

## 3. 推荐方案 A 架构

```
Android 手机
┌─────────────────────────────────────────┐
│  MoMo UNO.apk（Capacitor 壳）            │
│  MainActivity → WebView（sensorLandscape）│
│  server.url = https://<你的域名>          │
└──────────────────┬──────────────────────┘
                   │ HTTPS /api/**     WSS /api/ws
                   ▼
      Vercel Functions（sin1 新加坡）
        ├─ src/app/api/**        房间 / 账号 / 管理 / 定时清理
        └─ api/ws.ts             WebSocket 网关（跨实例 Pub/Sub）
                   │
                   ▼
      Upstash Redis（房间热状态 / 用户 / 配置 / 锁 / Pub/Sub）
```

- 同源：WebView 直接加载远程 URL，`location.origin === https://<域名>`，因此相对路径请求、Cookie、localStorage、`wss://<域名>/api/ws` 与浏览器版完全一致。
- 更新：改前端/服务端 → `git push` 到 Vercel 即生效，**已安装的 APK 不需重装**；只有原生壳（图标、权限、横屏、插件）变更才需重新出包。

---

## 4. 需要新增 / 修改的文件

### 4.1 新增 `capacitor.config.ts`

```ts
import type { CapacitorConfig } from "@capacitor/cli";

// 远程加载模式：webDir 仅作占位（cap sync 会拷贝进 android 资产目录），
// 实际页面由 server.url 指向的线上站点提供，保证与 Web 版同源。
const config: CapacitorConfig = {
  appId: "com.momo.uno",                 // 上架后不可更改，先确定
  appName: "MoMo UNO",
  webDir: "capacitor/www",               // 新建目录，放一个 loading 占位 index.html
  server: {
    url: process.env.CAP_SERVER_URL || "https://<你的域名>",
    cleartext: false,                    // 只允许 HTTPS：Cookie secure + WSS 需要
    androidScheme: "https",
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
```

> 说明：`public/` 目录当前不存在，且 `public/` 会被 Next 直接对外暴露；占位页放在独立的 `capacitor/www/index.html`（纯静态加载动画或「加载失败请检查网络」兜底），避免污染 Web 站点。

### 4.2 生成 `android/` 原生工程（`npx cap add android` 后按需改）

**`android/app/src/main/AndroidManifest.xml`**

```xml
<application
    android:usesCleartextTraffic="false"
    ... >
    <activity
        android:name=".MainActivity"
        android:exported="true"
        android:screenOrientation="sensorLandscape"
        android:configChanges="orientation|screenSize|keyboardHidden|screenLayout|smallestScreenSize|uiMode"
        android:windowSoftInputMode="adjustResize"
        ... />
</application>
<!-- 只保留 INTERNET；不申请存储 / 相机 / 定位 / 通知 -->
<uses-permission android:name="android.permission.INTERNET" />
```

- `sensorLandscape`：横屏锁定，原生层保证游戏始终横屏，`OrientationGate` 在横屏下走 `layout-landscape` 紧凑布局；
- `configChanges`：防止旋转/分屏细节触发 Activity 重建导致 WebView 重新加载；
- `adjustResize`：聊天输入时软键盘不遮挡输入框（横屏 + 全屏模式需真机验证）。

**`MainActivity`（可选增强，Kotlin/Java 均可）**

- 返回键：通过 `@capacitor/app` 的 `backButton` 事件——房间页弹「确定离开房间？」，大厅「再按一次退出」；
- Android 15+ 强制 edge-to-edge：配合 `viewportFit: cover` 与 `env(safe-area-inset-*)`，验证刘海/挖孔不遮挡「表情 / 发言」按钮；
- 可选：沉浸式隐藏状态栏 / 导航栏；游戏进行中 `FLAG_KEEP_SCREEN_ON` 屏幕常亮。

### 4.3 图标与启动页

- 用现有原创吉祥物（`src/components/Mascot.tsx` 的 SVG）导出 512×512 图标，生成 adaptive icon（前景 + 背景色）与各密度 mipmap；
- 启动页：`@capacitor/splash-screen` 纯色背景 + 吉祥物，避免白屏。

### 4.4 `.gitignore` 增补

```gitignore
# Android / Capacitor
android/.gradle/
android/build/
android/app/build/
android/local.properties
android/key.properties
*.keystore
*.jks
```

---

## 5. 构建环境

### 5.1 本机现状（已检测）

| 项 | 结果 |
|---|---|
| Node / npm | `v22.23.4` / `10.9.9` |
| JDK | **未安装**（`java` 不存在） |
| Android SDK / adb / gradle | **未安装**（`ANDROID_HOME` 为空） |
| 已有 CI | 无 `.github/` |

### 5.2 版本选型

| 组合 | 要求 | 适用 |
|---|---|---|
| **Capacitor 8.7.x（推荐先跑通）** | Node ≥ 22（本机满足）、Android Studio ≥ 2025.2.1、API 24+、JDK 由 Android Studio 自带（JDK 21） | 不折腾 Node，直接开干 |
| Capacitor 9.2.x（最新） | Node ≥ 24（需升级本机 Node）、Android Studio ≥ 2026.1.4、minSdk 26（Android 8.0+） | 追新 / 新项目；壳本身无复杂插件，8.x 足够稳定 |

### 5.3 两条构建路径

**路径 1：本机 Android Studio（推荐，便于真机调试）**

1. 安装 Android Studio（含 SDK Manager、platform-tools/adb、内置 JDK）；
2. SDK Manager 安装 `Android SDK Platform`（API 36）+ `Build-Tools` + `Platform-Tools`；
3. 配置环境变量 `ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk`，`PATH` 追加 `%ANDROID_HOME%\platform-tools`；
4. 首次 Gradle 构建需联网拉依赖（约数百 MB，可能 10 分钟+）；国内网络可在 `android/gradle/wrapper/gradle-wrapper.properties` 换腾讯/阿里镜像，`android/build.gradle` 仓库加阿里云 maven 镜像；
5. 手机开「开发者选项 → USB 调试」，`adb devices` 确认连接。

**路径 2：GitHub Actions 云构建（本机零安装）**

- 新增 `.github/workflows/android.yml`：`ubuntu-latest`（预装 Android SDK）→ `actions/setup-node` + `actions/setup-java`（temurin 21）→ `npm ci` → `npx cap sync android` → `./gradlew assembleRelease` → 上传 APK artifact / 创建 Release；
- 适合本机不装 Android Studio，或团队协作；签名 keystore 放 GitHub Secrets（base64 解码）。

> 建议：**路径 1 出 debug 包做真机验证 → 稳定后上路径 2 出签名包并自动化发版**。

---

## 6. 构建步骤（命令级）

### 6.1 一次初始化

```bash
# 0) 安装 Capacitor 8.x（匹配本机 Node 22）
npm i -D @capacitor/cli@^8.7.2
npm i @capacitor/core@^8.7.2 @capacitor/android@^8.7.2
# 可选原生插件（第二阶段再装亦可）
npm i @capacitor/app @capacitor/status-bar @capacitor/splash-screen

# 1) 创建占位资源目录（webDir）
mkdir -p capacitor/www && echo '<!doctype html><meta charset="utf-8"><title>MoMo UNO</title>' > capacitor/www/index.html

# 2) 初始化 Capacitor 配置（生成 capacitor.config.ts，再按 4.1 修改）
npx cap init "MoMo UNO" com.momo.uno --web-dir=capacitor/www

# 3) 生成 Android 原生工程
npx cap add android

# 4) 同步配置 / 插件 / 图标到原生工程
npx cap sync android
```

### 6.2 调试包（自测）

```bash
cd android
./gradlew assembleDebug
# 产物：android/app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/debug/app-debug.apk
# 需要看 WebView 日志时：adb logcat | grep -i capacitor
```

> 若 `CAP_SERVER_URL` 指向本地/局域网 http 地址调试：仅 debug 包临时把 `capacitor.config.ts` 的 `cleartext` 改为 `true`，正式包必须保持 `false`。

### 6.3 正式签名包

```bash
# 1) 生成 keystore（只做一次，妥善备份！）
keytool -genkeypair -v -keystore momo-uno-release.keystore -alias momo-uno \
  -keyalg RSA -keysize 2048 -validity 10000

# 2) 写入 android/key.properties（已 gitignore，绝不入库）
# storeFile=../momo-uno-release.keystore
# storePassword=***
# keyAlias=momo-uno
# keyPassword=***

# 3) 在 android/app/build.gradle 读取 key.properties 并配置 signingConfigs.release

# 4) 出包
cd android
./gradlew assembleRelease      # APK → android/app/build/outputs/apk/release/app-release.apk
./gradlew bundleRelease        # AAB（上架 Google Play 时用）→ .../bundle/release/app-release.aab
```

### 6.4 后续修改流程

```bash
# 改了 capacitor.config.ts / 插件 / 图标 / 权限后
npx cap sync android
# 只改了 Next.js 前端或服务端：不需要重新打 APK（Vercel 部署后即生效）
```

---

## 7. 体验增强项（第二阶段，可选）

| 项 | 价值 | 依赖 |
|---|---|---|
| 返回键：房间内确认离开；大厅「再按一次退出」 | 避免误触直接退出游戏 | `@capacitor/app` |
| 沉浸式横屏（隐藏状态栏）/ 沉浸式导航栏 | 牌桌可视区域更大 | `@capacitor/status-bar` + MainActivity |
| 对局中屏幕常亮 | 防止 10 秒倒计时期间息屏被判超时 | `@capacitor-community/keep-awake` 或 `FLAG_KEEP_SCREEN_ON` |
| 断网 / 加载兜底页 + 重试 | 域名不可达时不是 WebView 默认错误页 | 占位页 + 前端网络检测 |
| 复制邀请链接降级 | `navigator.clipboard.writeText` 在 WebView 个别版本失败 | 现有页面已有降级提示，验证即可 |
| 版本检查 / 分享 APK | 原生壳更新后提醒升级 | 远程 `version.json` + `App.getInfo()` |
| 震动反馈 | 出牌/罚牌触感 | `@capacitor/haptics`（非必须）|

---

## 8. 风险与注意事项

1. **域名可达性是最大风险（P0）**：`*.vercel.app` 在中国大陆可能被污染/限速（README 已提示）。APK 安装后一旦打不开等于不可用。上线前必须用手机 4G/5G 多运营商实测；优先绑定自定义域名。若仍不稳定，按 README 第 6 节把 `api/ws.ts` + 存储迁到国内云（阿里云/腾讯云函数 + Redis），**前端与壳零改动**，只改 `server.url`。
2. **必须 HTTPS**：生产 Cookie `secure: true`，http 下登录态无法写入；Android 9+ 默认禁止明文流量。调试包临时放开明文仅限本地联调。
3. **WebView 内核版本**：Next 16 + React 19 产物面向现代浏览器，过旧 WebView（约 Chrome < 111）可能白屏或脚本报错。上线前用 2~3 台真机（含一台老机型）验证；如命中，可在 `package.json` 加 `browserslist` 让 SWC 降级转译或加错误边界提示。
4. **minSdk**：Capacitor 8 默认 minSdk 23（Android 6+），Capacitor 9 默认 minSdk 26（Android 8.0+）。低端机动画/WebGL 性能有限，建议至少 Android 8。
5. **签名密钥丢失 = 无法覆盖升级**：`keystore`、`key.properties` 严禁入库，备份到离线介质/密码管理器。
6. **`appId` 上架后不可改**：先确认包名（建议 `com.momo.uno` 或 `com.<域名反写>.uno`），用 debug 包验证后再定。
7. **中国大陆分发合规**：仅好友内测（直接发 APK）基本无门槛；公开运营/上架应用商店需 APP 备案（工信部）、隐私政策，商店还要求软著。本 App 只申请 `INTERNET` 权限，无第三方采集 SDK，合规成本低。
8. **管理后台**：APK 内也能打开 `/admin`，功能不受影响；若不希望普通玩家看到入口，后续可在 Web 端按 UA 隐藏（不影响功能）。
9. **息屏 / 切后台**：WebView 可能被系统暂停，WS 断线后依赖现有重连 + 全量快照恢复；「切后台 30 秒回来仍能正常出牌」必须真机实测。
10. **原生壳更新频率低**：网站内容随 Vercel 自动更新；只有壳配置/插件/图标变更才需重发 APK，维护成本很低。

---

## 9. 真机验收清单

- [ ] 首次启动：图标 → 大厅可交互耗时（Wi-Fi / 4G / 5G 各测）
- [ ] 竖握手机时画面仍为横屏（`sensorLandscape` 生效），左右两个横屏方向都能正常显示
- [ ] 注册 / 登录 / 杀进程重开仍保持登录（Cookie + localStorage 持久化）
- [ ] 创建普通房 & 聚会房、加入房间、出牌、摸牌、跳过、UNO 审判、倒计时正常
- [ ] 聊天输入时软键盘不遮挡输入框；表情面板、发言面板位置正常
- [ ] 切后台 30 秒 / 锁屏 30 秒后回来：WS 自动重连或降级轮询，状态恢复
- [ ] 断网 → 提示与重试 → 恢复网络后自动恢复
- [ ] 返回键：房间内弹确认；大厅再按一次退出
- [ ] 刘海 / 挖孔屏：安全区不遮挡按钮与手牌
- [ ] 老机型 / 低版本 WebView：不白屏
- [ ] 管理员后台 `/admin` 登录与操作正常（如需要）

---

## 10. 实施计划与产出

| 阶段 | 内容 | 产出 | 预估 |
|---|---|---|---|
| P0 前置确认 | 确认线上 HTTPS 域名、包名 `appId`、目标 Android 版本、分发方式 | 确认单 | — |
| P1 壳工程 | 安装 Capacitor 8.7、`capacitor.config.ts`、`cap add android`、横屏/权限/返回键/图标/启动页 | 可构建的 `android/` 工程 | 0.5 天 |
| P2 调试包 | 本机装 Android Studio + SDK（或 GitHub Actions），出 `app-debug.apk` | debug APK | 0.5~1 天（取决于下载） |
| P3 真机验证 | 按第 9 节清单逐项过，修复兼容问题 | 验证记录 | 0.5 天 |
| P4 正式包 | keystore、签名配置、`assembleRelease`、`docs/APK_BUILD.md` | 签名 `app-release.apk` + 构建文档 | 0.5 天 |
| P5 可选增强 | 常亮、沉浸式、加载兜底页、检查更新 | 迭代版 APK | 按需 |

---

## 11. 待确认事项（阻塞 P0）

1. **线上域名**：项目是否已部署到 Vercel 并有手机可访问的 HTTPS 域名？若未部署，需先按 `DEPLOY.md` 上线（APK 的前置条件）。
2. **分发方式**：只给自己/朋友安装（直接发 APK）还是上应用商店（需 AAB + 软著/备案）？
3. **构建环境**：本机安装 Android Studio 还是走 GitHub Actions 云构建？Capacitor 用 8.7（沿用 Node 22）还是升级 Node 24 用 Capacitor 9？
