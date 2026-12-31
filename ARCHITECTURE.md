# 架构设计

## 分层

```
玩家浏览器 / 管理员浏览器
        │  WS (/api/ws)  +  REST (/api/**)
        ▼
Vercel Functions (Fluid compute, Node.js)
  ├─ api/ws.ts            WebSocket 网关：鉴权、心跳、空闲断连、跨实例扇出
  ├─ app/api/**           房间动作、快照、管理后台 API、Cron
  └─ src/lib/engine.ts    纯函数权威牌局引擎
        │
        ▼
Upstash Redis
  ├─ 房间热状态 / 用户 / 全服表情包 / 系统配置 / 审计日志
  ├─ Pub/Sub 跨实例广播 (TCP psubscribe)
  └─ SET NX PX 分布式锁
```

## 服务端权威原则

- 牌堆、洗牌、发牌、合法性校验、计时、UNO 审判、罚摸、计分全部在服务端执行。
- 广播快照按 `viewerId` 裁剪手牌，玩家只能看到自己的牌与其他人的牌数。
- 每次状态变更在 `withLock("room:" + code)` 内完成：读房间 → `applyTimeout` → 执行动作 → 保存 → `publish`。
- 客户端只做展示与输入；收到 `sync` 事件后拉取最新个人快照。

## 状态机

```
waiting ──start_game(满足人数)──▶ playing(awaiting_play)
                                    │
                   出牌剩 1 张 ──────┼──▶ unoWindow 打开（独立字段，4s）
                                    │      ├─ 拍键 → unoCalledAt
                                    │      └─ 审判 → 按时间戳罚摸并关闭窗口
                                    │
                          出完手牌 / 桌时到 / 人数不足
                                    ▼
                                finished ──房主续桌──▶ playing
```

`phase` 仅保留 `idle | awaiting_play | finished`，UNO 窗口为独立字段，避免阶段与窗口状态相互覆盖。`applyTimeout` 在每次读取/动作前惰性执行，保证任何请求进来都能先结算过期状态。

## 存储键设计

| Key | 类型 | 内容 | TTL |
|---|---|---|---|
| `momo:room:{CODE}` | JSON | 完整房间状态 | 6 小时（活跃时每次保存刷新） |
| `momo:config` | JSON | SystemConfig | 永久 |
| `momo:stickers` | JSON | 全服表情包数组 | 永久 |
| `momo:users` | JSON | 用户字典（含管理员密码哈希） | 永久 |
| `momo:audit` | JSON | 最近 500 条审计日志 | 永久 |
| `momo:lock:{key}` | String | 分布式锁令牌 | 3 秒 |
| `momo:pub:room:{CODE}` | Pub/Sub | 房间事件广播 | 瞬时 |

用户/表情/配置体量极小（几十 KB 内），整体 JSON 读写使每次动作的命令数保持在 2~6 条，贴合 Upstash 免费额度。

## 断线重连与降级

- WS 连接建立时校验房间码与 `clientId`（不匹配直接断开）。
- 客户端每 25 秒发 ping；服务端 90 秒无活动主动关闭以节省 Hobby 预置内存。
- Vercel `maxDuration=300` 导致连接 5 分钟后关闭，客户端指数退避重连并拉全量快照。
- 连续 3 次 WS 失败自动降级为 2 秒轮询，每 20 秒尝试重连；本地 `next dev` 即走此路径。

## 容量与免费额度估算

运营模型：日常 8 人 2 桌 × 1h/天；节假日 16 人 × 2h/天（按每月 10 天）。

- 出牌命令数 ≈ `桌时 ÷ 出牌间隔 × 桌数 × 每次动作命令数`。单次出牌用锁+读写+PUBLISH 约 6 条，Lua 合并后可降至 2~3 条。
- 日常约 26~52 万命令/月，节假日叠加约 60~85 万/月（Upstash Free 为 50 万/月，超额按量约几美元）。
- Vercel 预置内存是更敏感的指标：2 个 2GB 实例 × 2h × 30 天 = 240 GB-hrs（额度 360），靠空闲断连控制。
- Neon Postgres 非必需，所有数据存于 Upstash；如需长期分析可定时导出 JSON。

## 审计与安全

管理员登录使用独立 `momo_admin` HttpOnly Cookie（HMAC-SHA256 签名）、scrypt 密码哈希、可选 TOTP 二次验证；所有后台写操作记录 `AuditLog`，含操作者、动作、目标、详情和时间戳。
