/** 俄罗斯转盘（命运转盘）共享常量与纯函数，前端与服务端均可安全引入 */

/** 转盘的 6 种结果，按盘面顺时针顺序排列：safe 位于正上方 */
export const ROULETTE_OUTCOMES = ["safe", 1, 2, 3, 4, 5] as const;

export type RouletteOutcome = (typeof ROULETTE_OUTCOMES)[number];

/** 每个扇区对应的圆心角（度） */
export const ROULETTE_SECTOR_DEG = 360 / ROULETTE_OUTCOMES.length;

/** 指针从开始转动到停在结果上的时长（毫秒），与服务端结算时间一致 */
export const ROULETTE_SPIN_MS = 3000;

/** 被触发玩家点击「开始」的最长等待时间（毫秒），超时由服务端自动开转，防止牌局卡死 */
export const ROULETTE_READY_MS = 15_000;

/** 6 种结果等概率产生，由传入的随机数函数决定，便于服务端权威结算与测试 */
export function rollRoulette(rng: () => number = Math.random): RouletteOutcome {
  const raw = Number(rng());
  const safe = Number.isFinite(raw) ? raw : 0;
  const idx = Math.min(ROULETTE_OUTCOMES.length - 1, Math.max(0, Math.floor(safe * ROULETTE_OUTCOMES.length)));
  return ROULETTE_OUTCOMES[idx];
}

/** 结果文案：safe → 「安全」，其余为「+N」 */
export function rouletteOutcomeLabel(outcome: RouletteOutcome): string {
  return outcome === "safe" ? "安全" : `+${outcome}`;
}

/** 结果对应的罚摸张数：safe 为 0，其余为 N */
export function roulettePenalty(outcome: RouletteOutcome): number {
  return outcome === "safe" ? 0 : outcome;
}

/** 结果在盘面上的扇区下标（safe 为 0，其余依次为 1~5） */
export function rouletteOutcomeIndex(outcome: RouletteOutcome | null | undefined): number {
  if (outcome === null || outcome === undefined) return 0;
  return Math.max(0, ROULETTE_OUTCOMES.indexOf(outcome));
}

/** 从事件数据还原结果（兼容旧数据或缺失 outcome 字段的情况） */
export function normalizeRouletteOutcome(value: unknown, amount = 0): RouletteOutcome {
  if (value === "safe") return "safe";
  if (typeof value === "number" && ROULETTE_OUTCOMES.includes(value as RouletteOutcome)) {
    return value as RouletteOutcome;
  }
  if (amount >= 1 && amount <= 5) return amount as RouletteOutcome;
  return "safe";
}
