# API 清单

玩家请求需携带 `x-client-id` 头（前端自动生成并持久化于 localStorage）；管理员请求需携带登录下发的 `momo_admin` HttpOnly Cookie。

错误统一返回 `{ "error": "说明", "code": "ERROR_CODE" }`。

## 公开接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查 |
| GET | `/api/config` | 公开系统配置与启用的全服表情包 |
| GET | `/api/rooms` | 开放房间列表（脱敏快照） |
| POST | `/api/rooms` | 创建房间 `{ type, password?, name, avatar? }` |
| GET | `/api/rooms/:code` | 获取个人快照（含本人手牌，自动结算超时） |
| DELETE | `/api/rooms/:code` | 离开房间 |
| POST | `/api/rooms/:code/join` | 加入房间 `{ password?, name, avatar? }` |
| POST | `/api/rooms/:code/action` | 执行游戏动作 |

### GameAction 类型

```ts
{ type: "play_card"; cardId: string; chosenColor?: "red"|"yellow"|"blue"|"green" }
{ type: "draw_card" }
{ type: "call_uno" }
{ type: "challenge_uno"; targetId: string }
{ type: "chat"; content: string }
{ type: "send_sticker"; stickerId: string }   // 仅接受全服启用的表情 ID
{ type: "kick_player"; targetId: string }     // 仅房主
{ type: "change_password"; password: string | null } // 仅房主
{ type: "start_game" }                        // 仅房主
{ type: "extend_table"; extraMinutes: number } // 仅房主
{ type: "heartbeat" }
```

动作返回 `{ ok, version, events }`，并通过 `room:CODE` 频道广播 `sync` 事件。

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
| GET/PUT | `/api/admin/config` | 系统参数读取与更新（含 `maxTables` 1~100） |
| GET | `/api/admin/audit` | 最近 100 条审计日志 |
| GET | `/api/cron/cleanup` | 定时清理与超时结算（`Authorization: Bearer CRON_SECRET`） |

## WebSocket

连接地址：`wss://<域名>/api/ws?code=XXXXXX&clientId=...`

- 连接成功返回 `{ "type": "ready", "code", "serverNow" }`
- 客户端可发 `{ "type": "ping" }`，服务端回 `{ "type": "pong", "serverNow" }`
- 房间状态变更推送 `{ "type": "sync", "version", "events", "serverNow" }`，客户端收到后调用 `GET /api/rooms/:code` 拉最新快照
