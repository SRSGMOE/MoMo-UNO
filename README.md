# MoMo UNO ✦

一款原创二次元可爱风多人在线 UNO 卡牌游戏，面向好友聚会与小型社群运营，可直接部署到 **Vercel**。全栈开源（MIT），核心规则与计时由服务端权威裁定。

## 核心特性

- **两种房间**：普通房 2~4 人（单副 108 张，每人 7 张）、聚会房 5~8 人（双副 216 张，每人 5 张）
- **房主权限**：创建房间、设置/修改密码、分享房间号与链接、请人出去（踢人黑名单）、开始牌局、续桌、自动转让房主
- **UNO 审判**：出到剩最后 1 张开启审判窗口；未拍 UNO 被审 → 出牌者罚摸；已拍仍被审 → 审判者罚摸；同窗口每人限审 1 次
- **双计时**：正常出牌 10 秒；被加牌/审判罚牌/超时后下次出牌缩短为 5 秒；服务端时间戳 + 惰性超时，掉线不卡桌
- **互动**：文字发言（限流 + 敏感词）、**全服统一表情包**（管理员维护，玩家不可自定义）
- **管理员后台 `/admin`**：实时总览、房间监控与强制解散、全服表情包管理、用户添加/编辑/封禁、**最多同时在线桌数 1~100**、规则参数配置、审计日志
- **实时通信**：WebSocket + 跨实例 Pub/Sub，断线自动重连并全量重放状态；WS 不可用时自动降级轮询
- **设备与方向适配**：电脑浏览器常规响应式显示；平板/手机竖屏提示旋转横屏（不强制缩放画面），横屏启用专用紧凑牌桌布局
- **免费额度友好**：日常 8 人 2 桌、节假日 16 人场景，Vercel Hobby + Upstash Free 即可运行

## 技术栈

| 层 | 技术 |
|---|---|
| 前端 | Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS |
| 实时 | `ws` on Vercel Functions (Fluid compute) + Redis Pub/Sub |
| 状态 | Upstash Redis（房间、用户、表情包、配置、审计、分布式锁） |
| 规则 | 纯 TypeScript 引擎（`src/lib/engine.ts`），无副作用可单测 |
| 测试 | Vitest（37 个用例覆盖规则、审判、计时、权限与冲突） |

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
npm test        # 运行 37 个自动化测试
npm run build   # 生产构建
npx tsc --noEmit
```

默认管理员：`admin` / `MomoUno@2026`（由 `ADMIN_PASSWORD` 环境变量控制，部署前务必修改）。

## 目录结构

```
api/ws.ts                 Vercel WebSocket 函数
src/app/                  大厅 / 牌桌 / 管理后台 / REST API
src/components/           原创吉祥物、卡牌、方向网关 (OrientationGate)、可爱风组件
src/lib/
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
