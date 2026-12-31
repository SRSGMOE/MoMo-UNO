export type CardColor = "red" | "yellow" | "blue" | "green" | "wild";

export type CardValue =
  | "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"
  | "skip" | "reverse" | "draw2" | "wild" | "wild4";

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
  /** 当前回合允许的出牌秒数（10 或 5） */
  turnDurationSec: number;
  unoWindow: UnoWindow | null;
  chat: ChatMessage[];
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
  role: UserRole;
  status: UserStatus;
  /** 仅管理员账号使用，绝不下发到前端 */
  passwordHash?: string;
  note: string;
  banReason?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SystemConfig {
  /** 最多同时在线桌数，管理员可设 1~100 */
  maxTables: number;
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
    unoCalled: boolean; restricted: boolean;
  }>;
  currentTurnPlayerId: string | null;
  turnDeadlineMs: number | null;
  turnDurationSec: number;
  topCard: Card | null;
  pendingColor: CardColor | null;
  direction: 1 | -1;
  unoWindow: UnoWindow | null;
  chat: ChatMessage[];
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
  | { type: "chat"; content: string }
  | { type: "send_sticker"; stickerId: string }
  | { type: "kick_player"; targetId: string }
  | { type: "change_password"; password: string | null }
  | { type: "start_game" }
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
  type: string;
  message: string;
  playerId?: string;
  createdAt: number;
}
