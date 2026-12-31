# Vercel 部署指南

按以下步骤操作，约 15 分钟可完成上线。

## 0. 前置准备

- GitHub 账号（用于代码托管并触发 Vercel 自动部署）
- Vercel 账号（Hobby 免费套餐即可；WebSocket 已在所有套餐 GA）
- Upstash 账号（免费档：250 MB、50 万命令/月、10,000 cmd/s，含持久化与备份）
- Vercel CLI ≥ 69（`npm i -g vercel@latest`，批量写入环境变量需要 `vercel env set --file`）

> 注意：不要使用 Vercel Marketplace 中的「Redis（Redis Cloud 官方）免费档」——它只有 30 MB、100 ops/sec 且**无持久化**，牌局状态重启即丢。本项目的存储适配器面向 Upstash Redis。

## 1. 推送代码到 GitHub

```bash
cd "uno card game"
git init
git add .
git commit -m "feat: initial MoMo UNO"
git branch -M main
git remote add origin https://github.com/<你的用户名>/momo-uno.git
git push -u origin main
```

## 2. 一键自动配置环境变量（推荐）

```bash
npm i -g vercel@latest
vercel login
vercel link
npm run setup:vercel -- --dry-run   # 预览计划，不改动云端
npm run setup:vercel                # 自动安装 Upstash 并写入全部密钥
```

脚本 `scripts/setup-vercel.mjs` 自动完成：

1. `vercel install upstash/upstash-kv --billing-plan free` 创建并连接 Upstash，注入 `KV_REST_API_URL` / `KV_REST_API_TOKEN` / `REDIS_URL`。区域需与函数区域一致：`vercel.json` 已配置 `regions: ["sin1"]`（新加坡，面向中国大陆延迟更低），Upstash 主区域请选 **Singapore (Southeast)**。
2. 同步写入 `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` / `UPSTASH_REDIS_TCP_URL`；代码层同时兼容两套命名，无需手动别名。
3. 自动写入默认 `ADMIN_PASSWORD=momouno` 与 `ADMIN_TOTP_SECRET=114514`，并用 `crypto.randomBytes` 生成 `SESSION_SECRET`、`CRON_SECRET` 写入 production/preview/development；**已存在的变量不会覆盖**（可重复运行）。
4. 打印初始管理员凭据；临时 `.env` 文件用完即删。`SESSION_SECRET` 即使不设置，代码也会在生产环境由 Upstash REST Token 自动派生稳定值。

参数：`--skip-install`（已手动安装 Upstash）、`--deploy`（配置后立即 `vercel --prod`）、`--reset-secrets`（强制重置管理员密码、TOTP 与密钥）、`--dry-run`（预览）。

## 3. 手动配置 Upstash 与环境变量（备选）

**方式 A（Marketplace）**：Vercel 控制台 → `Storage` / `Marketplace` → 搜索 **Upstash** → Redis → Free → 主区域选 **Singapore (Southeast)**（与 `vercel.json` 的 `regions: ["sin1"]` 同区，面向中国大陆延迟更低）→ 连接项目。自动注入 `KV_REST_API_URL`、`KV_REST_API_TOKEN`、`REDIS_URL`。

**方式 B（官网）**：upstash.com → Create database → Region 选 `Singapore (ap-southeast-1)` → Type 选 `Redis` → Free → 复制 REST URL / REST Token / TCP URL。

代码中的 `src/lib/env.ts` 会自动识别 `KV_REST_API_*` 与 `REDIS_URL`（仅 `redis://` / `rediss://`），且管理员密码、TOTP 密钥、会话密钥均有默认值或自动派生，因此手动配置时**只需提供 Upstash 连接信息**；下表其余变量均为可选覆盖项。

Vercel 项目 → `Settings → Environment Variables`，添加：

| 变量 | 必填 | 说明 |
|---|---|---|
| `UPSTASH_REDIS_REST_URL` 或 `KV_REST_API_URL` | 是 | Upstash REST URL，两套命名自动兼容 |
| `UPSTASH_REDIS_REST_TOKEN` 或 `KV_REST_API_TOKEN` | 是 | Upstash REST Token，两套命名自动兼容 |
| `UPSTASH_REDIS_TCP_URL` 或 `REDIS_URL` | 强烈建议 | Upstash TCP 地址 `redis://...`，用于 WS 跨实例 Pub/Sub |
| `ADMIN_PASSWORD` | 否 | 管理员密码，默认 `momouno`，建议上线后修改 |
| `SESSION_SECRET` | 否 | 签名管理员 Cookie；留空时生产自动由 Upstash REST Token 派生稳定密钥 |
| `CRON_SECRET` | 否 | 定时任务鉴权令牌，一键脚本自动生成 |
| `ADMIN_TOTP_SECRET` | 否 | TOTP 密钥，默认 `114514`，登录页自动填入验证码；设为 `off` 可关闭 |
| `NEXT_PUBLIC_APP_URL` | 可选 | 分享链接域名，留空则使用当前访问地址 |
| `UNO_STORE_DRIVER` | 否 | 生产留空或填 `upstash`；本地填 `memory` |

`vercel.json` 已配置：
- `api/ws.ts` 的 `maxDuration = 300`（Hobby 上限）
- `app/api/**` 的 `maxDuration = 10`
- 每日 03:00 UTC 清理 6 小时无活动房间并结算超时牌局（`/api/cron/cleanup`）

## 4. 导入项目并部署
（若已用 `vercel link` 关联，本步可跳过，直接执行 `vercel --prod`）

```bash
npm i -g vercel
vercel login
vercel link
vercel env pull .env.local
vercel --prod
```

或在 Vercel 控制台 `Add New → Project → Import` 选择 GitHub 仓库，确认环境变量与区域后点击 Deploy。后续每次 `git push` 自动部署。

## 5. 部署后验证清单

1. 打开 `https://<域名>/api/health` 返回 `{"ok":true}`。
2. 打开首页，创建普通房，另一个无痕窗口用房间号加入，确认出牌与倒计时同步。
3. 打开两个浏览器窗口分别进入同一房间，确认 WebSocket 状态显示「实时已连接」；若显示「轮询同步中」说明 `api/ws.ts` 未升级，检查 Fluid compute 与 `UPSTASH_REDIS_TCP_URL`。
4. 访问 `/admin`，用 `admin` / `momouno` 登录（验证码留空自动生成），验证：
   - 总览在线人数与桌数
   - 表情包管理中新增/停用表情后，牌桌表情面板同步变化
   - 用户管理中封禁一个测试账号，该账号再次进入被拒绝
   - 参数配置中把「最多同时在线桌数」临时改为 1，验证第 2 桌无法创建，再改回
   - 审计日志记录了上述操作
5. 用 `curl -H "Authorization: Bearer $CRON_SECRET" https://<域名>/api/cron/cleanup` 验证定时任务。
6. 建议上线后修改默认管理员密码与 TOTP 密钥：在「用户管理」中编辑 `admin` 账号设置新密码，并更新 `ADMIN_PASSWORD`、`ADMIN_TOTP_SECRET` 环境变量。

## 6. 运营成本估算

| 资源 | 日常 8 人 2 桌 × 1h/天 | 节假日 16 人 × 2h/天 | 免费额度 |
|---|---|---|---|
| Upstash 命令 | 约 26~50 万/月 | 约 60~85 万/月 | 50 万/月 |
| Upstash 存储 | <1 MB | <1 MB | 250 MB |
| Vercel 预置内存 | ~240 GB-hrs | ~320 GB-hrs | 360 GB-hrs |
| Vercel Active CPU | <0.6 CPU-hr | <1 CPU-hr | 4 CPU-hrs |
| Vercel 函数调用 | <8 万 | <15 万 | 100 万 |

- 日常：**0 元/月**。
- 节假日：Vercel Hobby 仍免费；Upstash 若超出 50 万命令，按量付费 `$0.20 / 10 万条`，通常多几美元；建议设月度预算上限或切到 Fixed $10/月。
- 关键防护：WS 空闲 90 秒自动断开 + 每 5 分钟 maxDuration 强制重连，避免 Hobby 预置内存被长期挂着的连接耗尽。

## 7. 中国大陆访问提示

面向中国大陆：`vercel.json` 已将函数区域设为 `sin1`（新加坡），Upstash 主区域选 Singapore (Southeast) 与之同区可显著降低实时出牌与 WebSocket 延迟。但中国大陆直连 Vercel 的稳定性仍受网络环境影响（`*.vercel.app` 可能被污染或限速），建议绑定自定义域名并先实测延迟与连接成功率；若不稳定，可将 `api/ws.ts` 与存储迁移到国内云服务，游戏规则引擎与前端无需改动。
