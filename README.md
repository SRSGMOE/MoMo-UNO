# MoMo UNO ✦

一款原创二次元可爱风多人在线 UNO 卡牌游戏，面向好友聚会与小型社群运营，可直接部署到 **Vercel**。全栈开源（MIT），核心规则与计时由服务端权威裁定。

## 核心特性

- **两种房间**：普通房 2~4 人（单副 112 张，每人 7 张）、聚会房 5~8 人（双副 224 张，每人 5 张）
- **俄罗斯转盘功能牌**：打出后下一位玩家的界面弹出 6 格命运转盘（安全 / +1 / +2 / +3 / +4 / +5），点击「开始」后指针转动 3 秒揭晓结果，服务端权威随机并结算罚摸；其他玩家会看到等待提示
- **房主权限**：创建房间、设置/修改密码、分享房间号与链接、请人出去（踢人黑名单）、开始牌局、续桌、自动转让房主
- **UNO 审判**：出到剩最后 1 张开启审判窗口；未拍 UNO 被审 → 出牌者罚摸；已拍仍被审 → 审判者罚摸；同窗口每人限审 1 次
- **双计时**：正常出牌 10 秒；被加牌/审判罚牌/超时后下次出牌缩短为 5 秒；服务端时间戳 + 惰性超时，掉线不卡桌
- **互动**：文字发言（限流 + 敏感词）、**全服统一表情包**（管理员维护，玩家不可自定义）
- **动画台桌**：毛毡椭圆牌桌，自己坐在左下，其余玩家沿顶部弧线入座（4 人桌按草稿图：左上 / 正上 / 右中；5~8 人桌沿弧线均匀铺开）；剩余牌数徽章挂在头像容器之外的右下角（放大加粗，≤2 张变粉提醒），聊天气泡与表情包气泡浮在头像侧上方。**当前回合玩家由一只会跳动的可爱大指针指着**；**倒计时只在出牌 / 跳过 / UNO 按钮正上方一行**（抖动的小闹钟 + 秒数，≤3 秒变粉加速），右上角不再显示回合状态；出牌区去掉全部文字标签与底框，只保留放大的卡牌——摸牌堆为一叠牌背，弃牌堆按已出牌数量叠放 1~5 层旧牌。所有操作按钮都在桌布上：中央下方是「出牌」（先选牌再确认，万能牌弹选色盘）、「跳过」（摸 1 张结束回合，也可直接点摸牌堆）、「UNO!」（窗口开启时自动变为「拍下 UNO」/「UNO 审判」并倒计时），右下竖排「表情」「发言」；手牌白底框位于桌布底部中央，框内只有卡牌（不显示标题、张数与提示语），发言 / 表情面板从手牌区上方展开，不遮挡按钮。出牌飞行动画、功能牌动画（跳过盖章、反转转盘、+2 / +4 飞牌、万能牌选色溅射）、摸牌 / 超时飞牌、UNO 审判与胜利彩带。
- **大厅与账号**：大厅四大区域（我的信息 / 创建房间 / 加入房间 / 敬请期待），前三者弹框操作；顶部状态栏展示在线桌数与在线人数，每 5 分钟刷新一次；不展示后台入口与开放桌子列表；支持注册 / 登录账号（账号、随机英文昵称、系统随机头像、密码确认、邮箱），登录 / 注册成功后直接回到大厅；登录后可在“我的信息”里更换内置头像（虎/猫/狗/破壳小鸡/猴/猪/波板糖/汉堡/西瓜/草莓/小丑/魔鬼 12 个 emoji）与修改昵称，未登录显示“请先登录”；后台可开关开放注册（关闭时大厅显示“尚未开放”），可选注册邮箱验证码，并支持通过绑定邮箱找回密码
- **移动端强制横屏**：手机 / 平板竖屏进入大厅（含牌桌与后台）时不再提示手动旋转，界面自动顺时针旋转 90° 以横屏样式展示（同时尽力尝试锁定系统横屏）；横屏下大厅四区域 2×2 铺满、状态栏与页脚压缩为单行，弹框两列排布并压缩字号，一屏即可完整显示全部内容，无需上下滑动；横屏下大厅四区域 2×2 铺满、状态栏与页脚压缩为单行，弹框两列排布并压缩字号，一屏即可完整显示全部内容，无需上下滑动
- **邮箱验证**：管理后台可配置是否开放注册、注册邮箱验证、找回密码邮箱验证、验证码有效期与发送间隔；验证码经 Resend 发送（`RESEND_API_KEY` + `MAIL_FROM`），开发环境未配置时直接回显验证码便于联调
- **管理员后台 `/admin`**：实时总览、房间监控与强制解散、全服表情包管理、用户添加/编辑/封禁、**最多同时在线桌数 1~100**、规则参数配置、审计日志
- **实时通信**：WebSocket + 跨实例 Pub/Sub，断线自动重连并全量重放状态；WS 不可用时自动降级轮询
- **设备与方向适配**：电脑浏览器常规响应式显示；平板/手机竖屏提示旋转横屏（不强制缩放画面），横屏启用专用紧凑牌桌布局
- **一键配置部署**：`npm run setup:vercel` 自动安装 Upstash 并生成/写入全部环境变量，代码兼容 Marketplace 变量命名
- **免费额度友好**：日常 8 人 2 桌、节假日 16 人场景，Vercel Hobby + Upstash Free 即可运行

## 技术栈

| 层 | 技术 |
|---|---|
| 前端 | Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS |
| 实时 | `ws` on Vercel Functions (Fluid compute) + Redis Pub/Sub |
| 状态 | Upstash Redis（房间、用户、表情包、配置、审计、分布式锁） |
| 规则 | 纯 TypeScript 引擎（`src/lib/engine.ts`），无副作用可单测 |
| 测试 | Vitest（60 个用例覆盖规则、审判、计时、权限、环境变量兼容、冲突、牌桌事件流、动画批次、座位布局与弃牌堆计数） |

> 本实现将用户/表情包/配置/审计统一存于 Upstash Redis，以减少部署依赖；极低并发下比额外引入 Postgres 更经济。如需要长期分析，可自行导出 JSON 到数据仓库。

## 快速开始（本地）

```bash
npm install
cp .env.example .env.local
# 保持 UNO_STORE_DRIVER=memory，本地无需 Upstash 即可体验
npm run dev
```

打开 `http://localhost:3000`。本地 `next dev` 无法升级 WebSocket，前端会自动降级为 2 秒轮询，功能完整可用；如需验证 WS，使用 `npm run dev:vercel`（需安装 Vercel CLI 并登录）。

```bash
npm test        # 运行 60 个自动化测试
npm run build   # 生产构建
npx tsc --noEmit
```

默认管理员：`admin` / `momouno`，TOTP 密钥 `114514`（登录页在验证码留空时自动按默认密钥生成当前 6 位码；如需关闭 TOTP 可将 `ADMIN_TOTP_SECRET` 设为 `off`）。二者可由环境变量覆盖，公开部署前建议修改。

## 部署到 Vercel（完整步骤）

约 15 分钟完成上线。更细节的说明见 [DEPLOY.md](./DEPLOY.md)。

### 0. 前置准备

- **GitHub 账号**：托管代码并触发 Vercel 自动部署
- **Vercel 账号**：Hobby 免费套餐即可（WebSocket 已在所有套餐 GA）
- **Vercel CLI ≥ 69**：批量写入环境变量需要 `vercel env set --file`

> ⚠️ 不要使用 Vercel Marketplace 中的「Redis（Redis Cloud 官方）免费档」：仅 30 MB、100 ops/sec 且**无持久化**，牌局状态重启即丢。本项目存储适配器面向 **Upstash Redis**。

### 1. 推送代码到 GitHub

```bash
cd "uno card game"
git init
git add .
git commit -m "feat: initial MoMo UNO"
git branch -M main
git remote add origin https://github.com/<你的用户名>/momo-uno.git
git push -u origin main
```

### 2. 一键自动配置环境变量（推荐）

```bash
npm i -g vercel@latest
vercel login          # 或在 CI 中设置 VERCEL_TOKEN
vercel link           # 关联当前 Vercel 项目
npm run setup:vercel -- --dry-run   # 先预览计划，不会改动云端
npm run setup:vercel                # 自动完成全部配置
```

`scripts/setup-vercel.mjs` 会自动完成：

1. 通过 `vercel install upstash/upstash-kv --billing-plan free` 创建 Upstash Redis 并连接项目，Marketplace 自动注入 `KV_REST_API_URL`、`KV_REST_API_TOKEN`、`REDIS_URL`。区域必须与函数区域一致：`vercel.json` 已配置 `regions: ["sin1"]`（新加坡，面向中国大陆延迟更低），Upstash 主区域请选 **Singapore (Southeast)**；若改用其他区域，两处需同步修改。
2. 读取注入值，同步写入 `UPSTASH_REDIS_REST_URL`、`UPSTASH_REDIS_REST_TOKEN`、`UPSTASH_REDIS_TCP_URL`。**代码层也已自动兼容 `KV_REST_API_*` 与 `REDIS_URL`**，无需手动添加别名。
3. 自动写入默认 `ADMIN_PASSWORD=momouno` 与 `ADMIN_TOTP_SECRET=114514`，并用 `crypto.randomBytes` 生成强随机 `SESSION_SECRET`、`CRON_SECRET`，一次性写入 `production,preview,development`。**已存在的变量不会覆盖**，重复运行安全幂等。
4. 打印初始管理员账号与默认凭据；临时 `.env` 文件用完即删。`SESSION_SECRET` 即使不配置也会由代码从 Upstash REST Token 自动派生稳定值，无需手工填写。

可选参数：`--skip-install`（已在控制台手动装好 Upstash）、`--deploy`（配置后立即 `vercel --prod`）、`--reset-secrets`（强制重置管理员密码、TOTP 与密钥）、`--dry-run`（仅预览）。首次 Marketplace 授权若需网页登录，请在浏览器完成授权后带 `--skip-install` 重跑。

### 3. 部署上线

```bash
vercel --prod
```

或在 Vercel 控制台 `Add New → Project → Import` 选择 GitHub 仓库，确认环境变量与区域后点击 Deploy。后续每次 `git push` 自动部署。

`vercel.json` 已预置：`api/ws.ts` 的 `maxDuration = 300`（Hobby 上限）、`app/api/**` 的 `maxDuration = 10`，以及每日 03:00 UTC 清理 6 小时无活动房间并结算超时牌局的 `/api/cron/cleanup`。

### 4. 部署后验证清单

1. 打开 `https://<域名>/api/health`，返回 `{"ok":true}`。
2. 首页创建普通房，另一个无痕窗口用房间号加入，确认出牌与倒计时同步。
3. 两个浏览器窗口进入同一房间，确认显示「实时已连接」；若显示「轮询同步中」，检查 Fluid compute 与 `UPSTASH_REDIS_TCP_URL`。
4. 访问 `/admin`，用 `admin` / `momouno` 登录（TOTP 验证码留空自动填入），逐项验证：总览人数与桌数、表情包新增/停用后牌桌同步、封禁测试账号后无法进入、把「最多同时在线桌数」临时改为 1 验证第 2 桌无法创建再改回、审计日志留痕。
5. `curl -H "Authorization: Bearer $CRON_SECRET" https://<域名>/api/cron/cleanup` 验证定时任务（Vercel Cron 会自动携带该头）。
6. **建议上线后修改默认管理员密码与 TOTP 密钥**：在「用户管理」中编辑 `admin` 账号设置新密码，并同步更新 `ADMIN_PASSWORD`、`ADMIN_TOTP_SECRET` 环境变量。

### 5. 手动配置环境变量（备选）

若不使用一键脚本，可在 Vercel 项目 → `Settings → Environment Variables` 手动填写。代码会自动识别 Marketplace 注入的 `KV_REST_API_*` 与 `REDIS_URL`，只需补齐密钥类变量：

| 变量 | 必填 | 说明 |
|---|---|---|
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | 二选一 | Marketplace 自动注入；或填下方 `UPSTASH_REDIS_REST_*` |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | 二选一 | Upstash 官网 REST URL / Token，优先于 `KV_REST_API_*` |
| `UPSTASH_REDIS_TCP_URL` 或 `REDIS_URL` | 强烈建议 | `redis://` / `rediss://`，用于 WS 跨实例 Pub/Sub |
| `ADMIN_PASSWORD` | 否 | 管理员密码，默认 `momouno`，建议上线后修改 |
| `SESSION_SECRET` | 否 | 签名管理员 Cookie；留空时生产自动由 Upstash REST Token 派生稳定密钥 |
| `CRON_SECRET` | 否 | 定时任务鉴权令牌，一键脚本自动生成 |
| `ADMIN_TOTP_SECRET` | 否 | TOTP 密钥，默认 `114514`；设为 `off` 可关闭二次验证 |
| `NEXT_PUBLIC_APP_URL` | 可选 | 分享链接域名，留空则使用当前访问地址 |
| `UNO_STORE_DRIVER` | 否 | 生产留空或填 `upstash`；本地填 `memory` |

### 6. 运营成本与访问提示

| 资源 | 日常 8 人 2 桌 × 1h/天 | 节假日 16 人 × 2h/天 | 免费额度 |
|---|---|---|---|
| Upstash 命令 | 约 26~50 万/月 | 约 60~85 万/月 | 50 万/月 |
| Upstash 存储 | <1 MB | <1 MB | 250 MB |
| Vercel 预置内存 | ~240 GB-hrs | ~320 GB-hrs | 360 GB-hrs |
| Vercel Active CPU | <0.6 CPU-hr | <1 CPU-hr | 4 CPU-hrs |
| Vercel 函数调用 | <8 万 | <15 万 | 100 万 |

- 日常：**0 元/月**；节假日：Vercel Hobby 仍免费，Upstash 若超出 50 万命令按 `$0.20 / 10 万条` 计费（通常多几美元），建议设月度预算上限或切 Fixed $10/月。
- WS 空闲 90 秒自动断开 + 每 5 分钟 `maxDuration` 强制重连，避免 Hobby 预置内存被长期挂着的连接耗尽。
- 面向中国大陆：项目函数区域已设 `sin1`（新加坡），Upstash 选 Singapore (Southeast) 与之匹配，可显著降低实时出牌与 WebSocket 延迟；但中国大陆直连 Vercel 的稳定性仍受网络环境影响（`*.vercel.app` 可能被污染或限速），建议绑定自定义域名并先实测；若仍不稳定，可将 `api/ws.ts` 与存储迁移到国内云服务，规则引擎与前端无需改动。

## 目录结构

```
api/ws.ts                 Vercel WebSocket 函数
src/app/                  大厅 / 牌桌 / 管理后台 / REST API
src/components/           原创吉祥物、卡牌（UnoCard）、方向网关 (OrientationGate)、可爱风组件
src/components/room/      动画台桌：舞台与牌堆 (TableStage)、座位 (TableSeat)、特效层 (FxLayer)、
                          事件→动画批次 (table-fx)、动画调度 (useTableFx)、聊天/表情面板 (ChatDock)
scripts/setup-vercel.mjs   Vercel 环境变量一键配置脚本
src/lib/
  env.ts                  环境变量统一解析（自动兼容 Marketplace 命名、默认凭据与自动派生）
  constants.ts            前后端共享默认凭据常量（无 Node 依赖）
  totp-client.ts          浏览器端 TOTP 验证码生成（登录页自动填入）
  deck.ts                 牌堆、洗牌与回收
  engine.ts               权威规则引擎（纯函数）
  config.ts               默认配置与冲突收敛
  store.ts                存储接口 + MemoryStore
  upstash-store.ts        Upstash Redis 适配器
  service.ts              房间与管理业务服务
  auth.ts                 密码哈希、JWT、TOTP
  default-data.ts         全服默认表情包与初始管理员
src/tests/                规则、审判、计时、管理、冲突测试
docs/CONFLICT_AUDIT.md    BUG 与冲突审计记录
```

## 文档

- [DEPLOY.md](./DEPLOY.md) — Vercel 完整部署步骤与成本
- [RULES.md](./RULES.md) — 游戏规则与运营参数
- [ARCHITECTURE.md](./ARCHITECTURE.md) — 架构、状态机与容量估算
- [API.md](./API.md) — 接口清单
- [CONTRIBUTING.md](./CONTRIBUTING.md) — 开源贡献指南
- [docs/CONFLICT_AUDIT.md](./docs/CONFLICT_AUDIT.md) — BUG 与冲突审计

## 设备与方向适配

| 设备 / 状态 | 表现 |
|---|---|
| 电脑浏览器 | 常规响应式布局，窗口宽窄自由适配，不触发旋转提示 |
| 平板 / 手机竖屏 | 展示「请横屏」引导层，隐藏牌桌内容；**不使用 viewport 或 transform 强制缩放**；若设备无法旋转，可选择按自然流式布局竖屏浏览 |
| 平板 / 手机横屏 | 启用 `layout-landscape` 紧凑布局：大厅双栏、牌桌一屏分区（状态/玩家/手牌/聊天同屏）、手牌横向滚动、聊天栏随视口高度自适应、刘海屏安全区适配 |

方向判定基于粗指针 (`pointer: coarse`) / 移动 UA 与视口宽高比，监听 `resize` 与 `orientationchange` 实时切换；桌面端（含窄窗口）始终保持常规布局。

## 美术与版权说明

本项目的「MoMo」吉祥物、配色、UI 与贴纸均为**原创设计**，仅采用米哈游游戏常见的明亮二次元可爱风视觉语言（柔和糖果色、圆润卡片、Q 版表情），**未使用任何米哈游或第三方 IP 的角色、图标、字体或素材**。项目以 MIT 协议开源。

## License

[MIT](./LICENSE)
