import type { RouletteOutcome } from "./roulette";

export type CardColor = "red" | "yellow" | "blue" | "green" | "wild";

export type CardValue =
  | "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"
  | "skip" | "reverse" | "draw2" | "roulette" | "wild" | "wild4";

export interface Card {
  id: string;
  color: CardColor;
  value: CardValue;
}

export type RoomType = "normal" | "party";
export type RoomStatus = "waiting" | "playing" | "finished";
export type GamePhase = "idle" | "awaiting_play" | "uno_window" | "finished";

export interface Player {
  id: string;
  name: string;
  avatar: string;
  seat: number;
  hand: Card[];
  /** 服务端记录喊 UNO 的时间戳；未喊为 null */
  unoCalledAt: number | null;
  /** 剩余受限回合数：>0 时该玩家出牌倒计时缩短为 5 秒 */
  restrictedTurns: number;
  /** 累计得分（加分制） */
  score: number;
  /** 等待开局阶段是否已点击准备（房主无需准备） */
  ready?: boolean;
  lastSeen: number;
  lastChatAt?: number;
  kicked?: boolean;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  name: string;
  kind: "text" | "sticker";
  content: string;
  stickerId?: string;
  createdAt: number;
}

export interface UnoWindow {
  playerId: string;
  openedAt: number;
  deadlineMs: number;
  /** 每个玩家在该 UNO 窗口内最多审判一次 */
  challengedBy: string[];
  resolved: boolean;
  /** 只有该玩家（下家）可以审判；旧数据可能缺省 */
  judgeId?: string;
}

/** 暂停 / 恢复继续 的全票表决状态 */
export interface PauseVote {
  requesterId: string;
  kind: "pause" | "resume";
  /** 已投同意票的其他玩家 id */
  approvals: string[];
  createdAt: number;
}

/** 俄罗斯转盘（命运转盘）：打出转盘牌后由下一位玩家开启 */
export interface RouletteState {
  /** 被触发转动转盘的玩家（打出转盘牌后的下一位） */
  playerId: string;
  openedAt: number;
  /** 玩家点击「开始」的截止时间；超时由服务端自动开转 */
  readyDeadlineMs: number;
  /** 服务端已确定的结果；null 表示仍在等待玩家点击开始 */
  result: RouletteOutcome | null;
  startedAt: number | null;
  /** 指针停下并结算惩罚的时间点（startedAt + 3 秒） */
  resolveAt: number | null;
  /** 是否已结算（罚摸已执行、回合计时已恢复） */
  settled: boolean;
  settledAt: number | null;
  /** 是否因玩家超时未点击而由服务端自动开转 */
  auto?: boolean;
}

/** 单局结束后的玩家成绩快照 */
export interface MatchPlayerRecord {
  id: string;
  name: string;
  avatar: string;
  /** 结算后的累计得分 */
  score: number;
  /** 本局得分变化 */
  delta: number;
  /** 结束时剩余手牌数 */
  handCount: number;
  isWinner: boolean;
}

/** 一局对局的结算记录；仅保存在房间数据内，房间销毁即一并清除 */
export interface MatchRecord {
  id: string;
  /** 该房间内的第几局（从 1 开始递增） */
  no: number;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  /** win：有人出完手牌获胜；timeout：本桌时长耗尽 */
  reason: "win" | "timeout";
  winnerId: string | null;
  winnerName: string | null;
  /** 按得分从高到低排序 */
  players: MatchPlayerRecord[];
}

export interface Room {
  code: string;
  type: RoomType;
  passwordHash: string | null;
  hostId: string;
  status: RoomStatus;
  phase: GamePhase;
  players: Player[];
  deck: Card[];
  discard: Card[];
  currentTurnIndex: number;
  direction: 1 | -1;
  /** 万能牌变更后指定的当前颜色 */
  pendingColor: CardColor | null;
  /** 当前回合截止时间（服务端毫秒时间戳） */
  turnDeadlineMs: number | null;
  /** 下一回合/下一次可操作开始生效的服务端时间（含 1 秒缓冲 / 功能牌展示锁） */
  turnStartsAt?: number | null;
  /** 当前回合允许的出牌秒数（10 或 5） */
  turnDurationSec: number;
  unoWindow: UnoWindow | null;
  /** 对局是否处于暂停状态 */
  paused?: boolean;
  /** 进入暂停的服务端时间戳，用于恢复时顺延各类倒计时 */
  pausedAt?: number | null;
  /** 正在进行的暂停/恢复全票表决 */
  pauseVote?: PauseVote | null;
  /** 本局已使用过「申请暂停」的玩家 id（每人每局 1 次） */
  pauseUsedIds?: string[];
  /** 命运转盘状态；null 表示当前没有转盘 */
  roulette?: RouletteState | null;
  chat: ChatMessage[];
  /** 最近若干条结构化牌桌事件（旧房间数据可能缺省，快照构建时按空数组处理） */
  recentEvents?: GameEvent[];
  /** 该房间内的对局记录（随房间销毁而清除） */
  matchHistory?: MatchRecord[];
  kickedIds: string[];
  mutedIds: string[];
  createdAt: number;
  tableStartedAt: number | null;
  tableDurationMs: number;
  lastActivityAt: number;
  /** 每次状态变更自增，用于乐观锁与重放 */
  version: number;
}

export interface Sticker {
  id: string;
  name: string;
  /** 内置可爱表情字符；若 imageUrl 存在则优先展示图片 */
  emoji: string;
  imageUrl?: string;
  category: "reaction" | "uno" | "taunt" | "party";
  bgColor: string;
  sortOrder: number;
  enabled: boolean;
  builtin: boolean;
  createdAt: number;
}

export type UserRole = "player" | "admin";
export type UserStatus = "active" | "banned";

export interface User {
  id: string;
  username: string;
  nickname: string;
  avatar: string;
  /** 注册账号绑定的邮箱（无需验证码） */
  email?: string;
  role: UserRole;
  status: UserStatus;
  /** 仅管理员/注册账号使用，绝不下发到前端 */
  passwordHash?: string;
  note: string;
  banReason?: string;
  createdAt: number;
  updatedAt: number;
}

/** 可安全下发到前端的用户信息（不含密码哈希） */
export type PublicUser = Omit<User, "passwordHash">;

export interface SystemConfig {
  /** 最多同时在线桌数，管理员可设 1~100 */
  maxTables: number;
  /** 是否开放玩家注册 */
  allowRegistration: boolean;
  /** 注册时是否必须完成邮箱验证码校验 */
  emailVerifyRegister: boolean;
  /** 是否开放邮箱找回密码 */
  emailVerifyReset: boolean;
  /** 邮箱验证码有效期（秒） */
  emailCodeTtlSeconds: number;
  /** 同一邮箱/账号两次发送验证码的最小间隔（秒） */
  emailCodeCooldownSeconds: number;
  normalTurnSeconds: number;
  restrictedTurnSeconds: number;
  unoWindowSeconds: number;
  unoPenaltyDraw: number;
  wrongChallengePenaltyDraw: number;
  timeoutPenaltyDraw: number;
  defaultTableMinutes: number;
  partyTableMinutes: number;
  chatCooldownMs: number;
  wsIdleTimeoutMs: number;
  allowNewRooms: boolean;
  announcement: string;
}

export type EmailCodePurpose = "register" | "reset";

/** 邮箱验证码记录（按用途 + 目标存储，带有效期与尝试次数） */
export interface EmailVerification {
  code: string;
  purpose: EmailCodePurpose;
  target: string;
  createdAt: number;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}

export interface AuditLog {
  id: string;
  adminId: string;
  adminName: string;
  action: string;
  target: string;
  detail: string;
  createdAt: number;
}

export interface RoomSnapshot {
  code: string;
  type: RoomType;
  status: RoomStatus;
  phase: GamePhase;
  hostId: string;
  playerCount: number;
  maxPlayers: number;
  hasPassword: boolean;
  players: Array<{
    id: string; name: string; avatar: string; seat: number;
    cardCount: number; score: number; isHost: boolean;
    ready: boolean;
    unoCalled: boolean; restricted: boolean;
  }>;
  currentTurnPlayerId: string | null;
  turnDeadlineMs: number | null;
  /** 下一回合/下一次可操作开始生效的服务端时间（含 1 秒缓冲 / 功能牌展示锁） */
  turnStartsAt: number | null;
  turnDurationSec: number;
  topCard: Card | null;
  /** 弃牌堆张数（含顶牌），用于按数量渲染叠牌式弃牌堆 */
  discardCount: number;
  pendingColor: CardColor | null;
  direction: 1 | -1;
  unoWindow: UnoWindow | null;
  paused: boolean;
  pausedAt: number | null;
  pauseVote: PauseVote | null;
  pauseUsedIds: string[];
  /** 命运转盘状态；null 表示当前没有转盘 */
  roulette: RouletteState | null;
  chat: ChatMessage[];
  /** 最近若干条结构化牌桌事件，用于客户端播放出牌 / 功能牌 / 回合动画 */
  recentEvents: GameEvent[];
  /** 房间内的对局记录，按时间正序；离开房间后随房间销毁而无法保存 */
  matchHistory: MatchRecord[];
  tableStartedAt: number | null;
  tableDurationMs: number;
  version: number;
  serverNow: number;
}

export interface PersonalSnapshot extends RoomSnapshot {
  myId: string;
  myHand: Card[];
  myConfig: SystemConfig;
  stickers: Sticker[];
}

export type GameAction =
  | { type: "play_card"; cardId: string; chosenColor?: CardColor }
  | { type: "draw_card" }
  | { type: "call_uno" }
  | { type: "challenge_uno"; targetId: string }
  | { type: "spin_roulette" }
  | { type: "dismiss_roulette" }
  | { type: "chat"; content: string }
  | { type: "send_sticker"; stickerId: string }
  | { type: "kick_player"; targetId: string }
  | { type: "change_password"; password: string | null }
  | { type: "set_ready"; ready: boolean }
  | { type: "start_game" }
  | { type: "request_pause"; kind: "pause" | "resume" }
  | { type: "vote_pause"; approve: boolean }
  | { type: "extend_table"; extraMinutes: number }
  | { type: "heartbeat" };

export interface ActionResult {
  ok: boolean;
  error?: string;
  code?: string;
  version?: number;
  events?: GameEvent[];
}

export interface GameEvent {
  /** 服务端落库时补充的唯一 ID，客户端据此去重并驱动牌桌动画 */
  id?: string;
  type: string;
  message: string;
  playerId?: string;
  createdAt: number;
  /** 出牌事件附带的卡牌 */
  card?: Card;
  /** 万能牌指定的颜色 */
  chosenColor?: CardColor;
  /** 受影响玩家（被跳过 / 被加牌 / 被审判者） */
  targetId?: string;
  /** 摸牌张数 / 获胜加分 */
  amount?: number;
  /** 反转后的方向 */
  direction?: 1 | -1;
  /** 俄罗斯转盘结果 */
  outcome?: RouletteOutcome;
}
