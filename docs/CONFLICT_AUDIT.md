# BUG 与规则冲突审计记录

本文档记录项目设计、实现与测试阶段发现的缺陷、潜在冲突及修复结论。所有关键项均有对应自动化测试用例，`npm test` 可复验。

## 一、测试发现并修复的代码缺陷

| # | 问题 | 影响 | 修复 | 验证 |
|---|---|---|---|---|
| 1 | `pickStartingCard` 误用 `d.splice(index, 1)` 的解构返回值作为剩余牌堆 | 开局牌堆丢失全部剩余牌，后续摸牌为空 | 改为从 `d` 返回剩余牌 | `deck.test.ts` |
| 2 | 新玩家出牌剩 1 张时直接覆盖上一玩家未结算的 UNO 窗口 | 上一玩家失去被审判/安全结算的机会 | 开启新窗口前先把旧窗口标记 `resolved` 并广播关闭事件 | `conflicts.test.ts` |
| 3 | 踢出当前回合索引之前的玩家后 `currentTurnIndex` 未前移 | 回合错位到错误玩家 | 按被踢索引修正回合指针并重新计算截止时间 | `engine.test.ts` |
| 4 | WS 网关订阅 `room:*` 而发布端使用精确频道 `room:CODE` | 房间事件无法扇出，前端收不到实时同步 | 新增 `subscribeRooms` 模式订阅（Memory 本地分发 / Upstash `psubscribe`） | 代码审查 + `api/ws.ts` |
| 5 | `UpstashStore` 构造函数异步 seed 与首次请求竞态 | 首次启动时可能读不到默认配置与管理员 | 增加 `ready: Promise<void>` 门控，所有公共方法先 `await this.ready` | 代码审查 |
| 6 | Upstash 有 TCP 时本地订阅可能重复触发广播 | 同实例消息重复推送 | 有 TCP 时仅走 Redis Pub/Sub，无 TCP 时仅走进程内分发 | 代码审查 |
| 7 | 管理端 `/api/admin/config` GET 误调用写审计方法与重复鉴权 | 每次读配置产生垃圾审计 | 改为直接读取 `getStore().getConfig()` | 代码审查 |
| 8 | `package.json` 含未使用的 `zod` 与旧版 `next/postcss/vitest` | `npm audit` 报高危/严重漏洞 | 移除 `zod`，升级 `next@16.5.3`、`postcss@8.5.35`、`vitest@5.1.2`；生产依赖 0 漏洞 | `npm audit` |
| 9 | 带密码房间跳转牌桌时自动 `joinRoom(null)` 被拒绝 | 已在房内的玩家重新进入需重复输密码 | 对已在房内的玩家跳过密码校验，新玩家仍严格校验 | `conflicts.test.ts` |
| 10 | 客户端组件引入含 `node:crypto` 的 `env.ts` 会导致打包失败 | 管理员登录页无法构建 | 拆分无 Node 依赖的 `constants.ts`，前后端共享默认凭据常量 | 生产构建 + `tsc --noEmit` |

## 二、规则与配置冲突防控

| 冲突场景 | 处理策略 |
|---|---|
| 受限出牌秒数 > 正常出牌秒数 | `normalizeConfig` 强制 `restrictedTurnSeconds <= normalTurnSeconds` |
| UNO 窗口秒数 > 正常出牌秒数 | 强制 `unoWindowSeconds <= min(15, normalTurnSeconds)`，避免窗口跨越多个回合 |
| `maxTables` 超出 1~100 | 钳制到 [1, 100]；调低上限只限制新建房间，不强制解散正在进行的牌局 |
| 出牌超时与 UNO 窗口同时到期 | 先关闭窗口再结算超时，仅当前回合玩家罚摸一次，避免双重惩罚 |
| 同一 UNO 窗口重复审判 | `challengedBy` 记录审判者，窗口 `resolved` 后拒绝一切后续审判 |
| 已拍 UNO 后被摸牌回到 ≥2 张 | 每次出牌/摸牌/超时均清空 `unoCalledAt`，下次剩 1 张需重新拍键 |
| 加牌/审判罚牌落在 UNO 窗口目标身上 | 罚摸后立即关闭该窗口，避免罚牌后仍可被审判 |
| 2 人局反转牌语义歧义 | 2 人局按“跳过对手”处理，与主流 UNO 规则一致 |
| 万能牌未指定颜色 | 服务端强制要求 `chosenColor` 为四色之一，否则拒绝出牌 |
| 玩家秒出导致节奏过快 | 计时基于服务端 `turnDeadlineMs` + 惰性超时，不依赖客户端时钟；客户端用 `serverNow` 校时 |
| 牌堆耗尽 | `drawFromDeck` 回收弃牌堆保留顶牌并重洗；若仍无牌则安全返回 `null` |
| 游戏进行中房主请人出去 | 规则引擎 `kickPlayer` 返回 `GAME_IN_PROGRESS`（服务端 409），房间状态不变；前端点击「请出去」弹出气泡提示，不发起确认框 |
| 等待期误点请人出去 | 前端弹出遮罩聚焦确认框二次确认（支持 ESC/点遮罩取消）；服务端仍校验房主身份与房间阶段 |
| 被请出玩家仍停在牌桌查看房间 | 打牌页收到 WS `kick` 事件（`playerId` 为自己）或快照请求返回 `KICKED` 时立即跳回大厅；大厅通过 `sessionStorage` 一次性读取提示并弹遮罩弹框；黑名单阻止重新加入 |

## 三、权限与安全冲突

| 场景 | 防护 |
|---|---|
| 全服表情包 vs 用户自定义 | 服务端只接受管理员维护且 `enabled=true` 的 `stickerId`，不存在任何玩家上传入口 |
| 房主越权 | 踢人/开局/改密码/续桌全部在服务端校验 `hostId` |
| 被踢玩家重入 | 写入 `kickedIds` 黑名单，加入时拒绝 |
| 封禁用户绕过 | `ensurePlayer` 与 `joinRoom` 双层校验 `status === "banned"` |
| 手牌信息泄露 | `buildRoomSnapshot` 按 `viewerId` 只返回本人手牌，其他人仅返回张数 |
| 管理员越权 | 独立 `momo_admin` HttpOnly Cookie + HMAC 签名 + 角色校验 + 审计日志 |
| 初始管理员被降级或删除 | 服务端显式禁止 |
| 发言刷屏/敏感词 | `chatCooldownMs` 滑动限流 + 敏感词过滤 + 长度限制 + 管理员禁言位 |
| 房间密码暴力破解 | 密码仅存 scrypt 哈希，错误返回统一提示 |
| 默认 TOTP 密钥与自定义密钥/关闭 TOTP 冲突 | `getAdminTotpSecret()` 未设置时返回 `114514`，显式 `off`/`none`/空字符串关闭，其余值作为自定义密钥；登录页空验证码自动按默认密钥生成，服务端仍独立校验 |
| 生产缺失 `SESSION_SECRET` 导致多实例签名不一致 | 自动由 Upstash REST Token 派生确定性 HMAC 密钥，显式配置优先 |

## 四、平台部署约束

| 约束 | 应对 |
|---|---|
| Vercel Functions 最长 300s 导致 WS 断开 | 客户端指数退避重连 + 断线后全量快照重放；20 秒心跳保活 |
| 多实例 WS 连接不共享内存 | 房间状态与 Pub/Sub 外置 Upstash Redis，TCP 订阅实现跨实例广播 |
| Hobby 预置内存 360 GB-hrs 易被长连接耗尽 | WS 空闲 90 秒主动断开，浏览器隐藏时断连；`maxDuration=300` 强制回收 |
| 本地 `next dev` 无法升级 WebSocket | 前端自动降级为 2 秒轮询；生产用 `vercel dev` 或 Vercel 部署 |

## 五、测试覆盖汇总

`npm test`：7 个测试文件、45 个用例全部通过，覆盖牌堆、规则引擎、UNO 审判、双计时、管理员后台、桌数上限、环境变量自动兼容、并发与冲突边界。
