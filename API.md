# API 清单

玩家请求需携带 `x-client-id` 头（前端自动生成并持久化于 localStorage）；已登录注册账号时以 `momo_player` HttpOnly Cookie 中的账号 ID 作为玩家身份；管理员请求需携带登录下发的 `momo_admin` HttpOnly Cookie。

错误统一返回 `{ "error": "说明", "code": "ERROR_CODE" }`。

## 公开接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查 |
| GET | `/api/config` | 公开系统配置与启用的全服表情包 |
| GET | `/api/stats` | 大厅状态栏：`{ onlineTables, onlinePlayers }` |
| POST | `/api/auth/register` | 注册账号 `{ username, nickname?, avatar?, password, confirmPassword, email, emailCode? }`，成功后下发 `momo_player` Cookie 并自动登录；关闭注册时返回 403 `REGISTRATION_CLOSED` |
| POST | `/api/auth/login` | 账号登录 `{ username, password }`，下发 `momo_player` Cookie |
| POST | `/api/auth/logout` | 退出登录并清除 `momo_player` Cookie |
| GET | `/api/auth/me` | 当前登录账号 `{ user }`，未登录返回 `{ user: null }` |
| PUT | `/api/auth/profile` | 修改资料 `{ nickname?, avatar? }`（头像仅限 `AVATARS` 内置列表，未登录返回 401） |
| POST | `/api/auth/email-code` | 发送邮箱验证码 `{ purpose: "register", email }` 或 `{ purpose: "reset", username, email }`，返回 `{ ok, expiresInSeconds, cooldownSeconds, debugCode? }` |
| POST | `/api/auth/reset-password` | 邮箱验证码找回密码 `{ username, email, code, password, confirmPassword }` |
| GET | `/api/rooms` | 开放房间列表（脱敏快照，大厅不展示） |
| POST | `/api/rooms` | 创建房间 `{ type, password?, name, avatar? }`（已登录时忽略 name/avatar，使用账号资料） |
| GET | `/api/rooms/:code` | 获取个人快照（含本人手牌，自动结算超时） |
| DELETE | `/api/rooms/:code` | 离开房间 |
| POST | `/api/rooms/:code/join` | 加入房间 `{ password?, name, avatar? }` |
| POST | `/api/rooms/:code/action` | 执行游戏动作 |

### 账号规则

- 账号：3~20 位字母、数字或下划线，唯一（不区分大小写），`admin` 为保留账号
- 密码：6~64 位；注册需 `confirmPassword` 一致
- 昵称：1~16 字；未填写时服务端生成随机英文名（形容词 + 名词，如 `SunnyBunny`）
- 头像：必须为项目内置 `AVATARS` 之一；未选择时随机分配，不支持自定义上传
- 邮箱：合法邮箱格式且唯一；是否要求验证码由后台 `emailVerifyRegister` 决定
- 后台可关闭注册（`allowRegistration=false`）：大厅注册页显示“尚未开放”，服务端返回 `REGISTRATION_CLOSED`
- 后台可开关找回密码邮箱验证（`emailVerifyReset`）：关闭后登录弹框显示“找回密码暂未开放”，服务端返回 `RESET_DISABLED`
- 邮箱验证码 6 位数字，有效期 `emailCodeTtlSeconds`（默认 600s）、发送冷却 `emailCodeCooldownSeconds`（默认 60s）、最多尝试 5 次；验证码存储于 `momo:email_code:{purpose}:{target}` 带 TTL
- 邮件发送通过 Resend（环境变量 `RESEND_API_KEY` + `MAIL_FROM`）；未配置时开发/测试环境返回 `debugCode` 便于联调，生产环境返回 503 `MAIL_NOT_CONFIGURED`

### GameAction 类型

```ts
{ type: "play_card"; cardId: string; chosenColor?: "red"|"yellow"|"blue"|"green" }
{ type: "draw_card" }
{ type: "call_uno" }
{ type: "challenge_uno"; targetId: string }
{ type: "spin_roulette" }                     // 仅被转盘选中的玩家：开始转动指针，3 秒后结算
{ type: "dismiss_roulette" }                  // 仅被转盘选中的玩家：确认结果后关闭转盘
{ type: "chat"; content: string }
{ type: "send_sticker"; stickerId: string }   // 仅接受全服启用的表情 ID
{ type: "kick_player"; targetId: string }     // 仅房主
{ type: "change_password"; password: string | null } // 仅房主
{ type: "set_ready"; ready: boolean }         // 仅等待开局阶段的非房主玩家
{ type: "start_game" }                        // 仅房主，且非房主玩家全部准备后可用
{ type: "request_pause"; kind: "pause" | "resume" } // 发起全票暂停/恢复表决（每人每局仅可发起 1 次暂停）
{ type: "vote_pause"; approve: boolean }      // 其他玩家对暂停/恢复表决投票
{ type: "extend_table"; extraMinutes: number } // 仅房主
{ type: "heartbeat" }
```

动作返回 `{ ok, version, events }`，并通过 `room:CODE` 频道广播 `sync` 事件。

### 牌桌事件流（`recentEvents`）

`GET /api/rooms/:code` 的快照包含 `recentEvents`（最近 40 条），用于前端播放牌桌动画并支持轮询降级后的补播。快照同时包含 `discardCount`（弃牌堆张数），前端据此把弃牌堆渲染成随张数增多的叠牌。`matchHistory` 为房间内的对局记录（最近 30 局，含 `no / reason / winner / players[score, delta, handCount]`），随房间销毁一并清除。每条事件带服务端生成的唯一 `id`，部分事件附带结构化字段：

| 字段 | 出现事件 | 说明 |
|---|---|---|
| `type` | 全部 | `play` / `skip` / `reverse` / `penalty_draw` / `draw` / `timeout` / `uno_called` / `challenge_success` / `challenge_failed` / `roulette_open` / `roulette_spin` / `roulette_result` / `finish` / `start` 等 |
| `card` | `play` | 打出的牌 `{ id, color, value }` |
| `chosenColor` | 万能牌 `play` | 玩家指定的颜色 |
| `targetId` | `skip` / `penalty_draw` / `roulette_open` / `roulette_result` | 被跳过、被加牌或被送上转盘的玩家 |
| `amount` | `penalty_draw` / `roulette_result` / `draw` / `timeout` / `challenge_*` / `finish` | 摸牌张数或获胜加分 |
| `direction` | `reverse` | 反转后的方向 |
| `outcome` | `roulette_result` | 转盘结果：`"safe"` 或 `1`~`5` |

快照中的 `roulette` 字段（无转盘时为 `null`）：`{ playerId, openedAt, readyDeadlineMs, result, startedAt, resolveAt, settled, settledAt, auto? }`。`result` 为 `null` 表示等待被选中玩家点击开始；`startedAt` / `resolveAt` 标记 3 秒转动窗口；`settled=true` 表示罚摸已结算、出牌倒计时已恢复。被选中玩家在转盘未结算前不能出牌 / 摸牌，超过 `readyDeadlineMs` 未点击则由服务端自动开转。

客户端先按事件 `id` 去重，再把 `play` 与其后紧跟的 `skip` / `reverse` / `penalty_draw` 合并为一个动画批次；`turn`、`chat`、`sticker` 等事件不参与牌桌动画（聊天与表情气泡由 `chat` 列表驱动）。

## 管理员接口

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/admin/login` | 登录 `{ username, password, totp? }`，设置 HttpOnly Cookie |
| POST | `/api/admin/logout` | 退出登录 |
| GET | `/api/admin/overview` | 在线人数、桌数、用户数、表情数、配置 |
| GET | `/api/admin/rooms` | 房间监控列表 |
| DELETE | `/api/admin/rooms?code=XXX` | 强制解散房间 |
| GET/POST/PUT/DELETE | `/api/admin/stickers` | 全服表情包 CRUD（`?id=` 删除） |
| GET/POST/PUT/DELETE | `/api/admin/users` | 用户添加/编辑/封禁/删除（`?id=` 删除） |
| GET/PUT | `/api/admin/config` | 系统参数读取与更新（含 `maxTables` 1~100、`allowRegistration`、`emailVerifyRegister`、`emailVerifyReset`、`emailCodeTtlSeconds`、`emailCodeCooldownSeconds`）；GET 额外返回 `mail` 邮件服务状态 |
| GET | `/api/admin/audit` | 最近 100 条审计日志 |
| GET | `/api/cron/cleanup` | 定时清理与超时结算（`Authorization: Bearer CRON_SECRET`） |

## WebSocket

连接地址：`wss://<域名>/api/ws?code=XXXXXX&clientId=...`

- 连接成功返回 `{ "type": "ready", "code", "serverNow" }`
- 客户端可发 `{ "type": "ping" }`，服务端回 `{ "type": "pong", "serverNow" }`
- 房间状态变更推送 `{ "type": "sync", "version", "events", "serverNow" }`，客户端收到后调用 `GET /api/rooms/:code` 拉最新快照
