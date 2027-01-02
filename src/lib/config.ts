import type { RoomType, SystemConfig } from "./types";

export const ROOM_CAPACITY: Record<RoomType, { min: number; max: number; handSize: number; decks: number }> = {
  normal: { min: 2, max: 4, handSize: 7, decks: 1 },
  party: { min: 5, max: 8, handSize: 5, decks: 2 },
};

export const MAX_TABLES_MIN = 1;
export const MAX_TABLES_MAX = 100;

export const DEFAULT_CONFIG: SystemConfig = {
  maxTables: 4,
  allowRegistration: true,
  emailVerifyRegister: false,
  emailVerifyReset: true,
  emailCodeTtlSeconds: 600,
  emailCodeCooldownSeconds: 60,
  normalTurnSeconds: 10,
  restrictedTurnSeconds: 5,
  unoWindowSeconds: 3,
  unoPenaltyDraw: 2,
  wrongChallengePenaltyDraw: 2,
  timeoutPenaltyDraw: 1,
  defaultTableMinutes: 60,
  partyTableMinutes: 120,
  chatCooldownMs: 800,
  wsIdleTimeoutMs: 90_000,
  allowNewRooms: true,
  announcement: "欢迎来到 Momo UNO，记得剩最后一张牌时拍下 UNO 哦！",
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/** 校验并规范化系统配置，消除参数之间的逻辑冲突 */
export function normalizeConfig(input: Partial<SystemConfig> | undefined, base: SystemConfig = DEFAULT_CONFIG): SystemConfig {
  const merged = { ...base, ...(input ?? {}) };
  const normalTurnSeconds = clamp(merged.normalTurnSeconds, 3, 60);
  const unoWindowSeconds = clamp(merged.unoWindowSeconds, 1, Math.min(15, normalTurnSeconds));
  return {
    maxTables: clamp(merged.maxTables, MAX_TABLES_MIN, MAX_TABLES_MAX),
    allowRegistration: merged.allowRegistration !== false,
    emailVerifyRegister: Boolean(merged.emailVerifyRegister),
    emailVerifyReset: merged.emailVerifyReset !== false,
    emailCodeTtlSeconds: clamp(Number(merged.emailCodeTtlSeconds ?? 600), 60, 1800),
    emailCodeCooldownSeconds: clamp(Number(merged.emailCodeCooldownSeconds ?? 60), 10, 300),
    normalTurnSeconds,
    restrictedTurnSeconds: clamp(merged.restrictedTurnSeconds, 1, normalTurnSeconds),
    unoWindowSeconds,
    unoPenaltyDraw: clamp(merged.unoPenaltyDraw, 1, 10),
    wrongChallengePenaltyDraw: clamp(merged.wrongChallengePenaltyDraw, 1, 10),
    timeoutPenaltyDraw: clamp(merged.timeoutPenaltyDraw, 1, 10),
    defaultTableMinutes: clamp(merged.defaultTableMinutes, 10, 360),
    partyTableMinutes: clamp(merged.partyTableMinutes, 10, 360),
    chatCooldownMs: clamp(merged.chatCooldownMs, 200, 10_000),
    wsIdleTimeoutMs: clamp(merged.wsIdleTimeoutMs, 30_000, 600_000),
    allowNewRooms: Boolean(merged.allowNewRooms),
    announcement: String(merged.announcement ?? "").slice(0, 200),
  };
}
