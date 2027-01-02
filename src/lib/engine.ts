import { createDeck, drawFromDeck, pickStartingCard } from "./deck";
import { ROOM_CAPACITY, normalizeConfig } from "./config";
import {
  ROULETTE_READY_MS, ROULETTE_SPIN_MS, rollRoulette, rouletteOutcomeLabel, roulettePenalty,
} from "./roulette";
import type {
  Card, CardColor, GameEvent, MatchRecord, PersonalSnapshot, Player, Room, RoomSnapshot, RouletteState,
  Sticker, SystemConfig,
} from "./types";

const FOUR_COLORS: CardColor[] = ["red", "yellow", "blue", "green"];

/** 每次操作后下一回合的缓冲时间（1 秒） */
export const TURN_BUFFER_MS = 1000;
/** 功能牌命中玩家后的展示（3 秒晃动）+ 淡出（2 秒）总时长，期间所有玩家不可操作 */
export const EFFECT_SHOWCASE_MS = 5000;
/** UNO 可拍窗口固定最长 3 秒 */
export const UNO_WINDOW_MAX_MS = 3000;
/** 会被展示给被命中玩家的功能牌 */
const TARGETED_CARDS = new Set(["skip", "draw2", "wild4", "roulette"]);

export function isTargetedCard(card: Pick<Card, "value">): boolean {
  return TARGETED_CARDS.has(card.value);
}

/** UNO 窗口时长：管理员可调小，但最长固定 3 秒（旧配置为 4 秒时也按 3 秒执行） */
export function unoWindowMs(config: SystemConfig): number {
  return Math.min(UNO_WINDOW_MAX_MS, Math.max(1000, config.unoWindowSeconds * 1000));
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function nextSeat(room: Room, from: number, step: number): number {
  const n = room.players.length;
  if (n === 0) return 0;
  return ((from + step) % n + n) % n;
}

export function topCard(room: Room): Card | null {
  return room.discard.length > 0 ? room.discard[room.discard.length - 1] : null;
}

export function effectiveColor(room: Room): CardColor | null {
  if (room.pendingColor) return room.pendingColor;
  const top = topCard(room);
  if (!top) return null;
  return top.color === "wild" ? null : top.color;
}

export function canPlay(card: Card, top: Card | null, color: CardColor | null): boolean {
  if (!top) return true;
  if (card.color === "wild") return true;
  if (color && card.color === color) return true;
  return card.value === top.value;
}

export function isPlayable(card: Card, room: Room): boolean {
  return canPlay(card, topCard(room), effectiveColor(room));
}

export function currentPlayer(room: Room): Player | null {
  return room.players[room.currentTurnIndex] ?? null;
}

export function cardScore(card: Card): number {
  if (card.value === "wild4") return 50;
  if (card.value === "wild") return 40;
  if (["skip", "reverse", "draw2", "roulette"].includes(card.value)) return 20;
  return Number(card.value);
}

/** 是否存在尚未结算的命运转盘（等待点击开始或指针转动中） */
export function pendingRoulette(room: Room): RouletteState | null {
  const r = room.roulette;
  return r && !r.settled ? r : null;
}

function pushEvent(
  events: GameEvent[],
  type: string,
  message: string,
  playerId?: string,
  now = Date.now(),
  extra?: Pick<GameEvent, "card" | "chosenColor" | "targetId" | "amount" | "direction" | "outcome">,
) {
  events.push({ type, message, playerId, createdAt: now, ...extra });
}

function drawCards(
  room: Room,
  player: Player,
  count: number,
  rng: () => number,
): number {
  let drawn = 0;
  for (let i = 0; i < count; i++) {
    const res = drawFromDeck(room.deck, room.discard, rng);
    if (!res.card) break;
    room.deck = res.deck;
    room.discard = res.discard;
    player.hand.push(res.card);
    drawn++;
  }
  return drawn;
}

function setTurnDeadline(room: Room, config: SystemConfig, now: number, startsAt = now) {
  const player = currentPlayer(room);
  if (!player || room.phase === "finished") {
    room.turnDeadlineMs = null;
    room.turnStartsAt = null;
    room.turnDurationSec = config.normalTurnSeconds;
    return;
  }
  const pending = pendingRoulette(room);
  if (pending && pending.playerId === player.id && pending.result === null) {
    // 等待被触发玩家点击「开始」：倒计时用作等待截止时间
    room.turnDurationSec = Math.max(1, Math.round(ROULETTE_READY_MS / 1000));
    room.turnStartsAt = startsAt;
    room.turnDeadlineMs = Math.max(pending.readyDeadlineMs, startsAt);
    return;
  }
  const restricted = player.restrictedTurns > 0;
  room.turnDurationSec = restricted ? config.restrictedTurnSeconds : config.normalTurnSeconds;
  room.turnStartsAt = startsAt;
  room.turnDeadlineMs = startsAt + room.turnDurationSec * 1000;
}

/** 为当前回合玩家重设计时（供离开房间等场景在回合状态变更后调用） */
export function setTurnTimer(room: Room, config: SystemConfig, now: number, startsAt = now): void {
  setTurnDeadline(room, config, now, startsAt);
}

/** 推进到下一个有效回合，skipCount=1 表示跳过一位；startsAt 为下一回合正式生效时间（含缓冲） */
export function advanceTurn(
  room: Room,
  config: SystemConfig,
  now: number,
  skipCount = 0,
  events: GameEvent[] = [],
  startsAt = now,
): void {
  if (room.players.length === 0 || room.phase === "finished") {
    room.turnDeadlineMs = null;
    room.turnStartsAt = null;
    return;
  }
  let step = room.direction;
  for (let i = 0; i < skipCount; i++) {
    step += room.direction;
  }
  room.currentTurnIndex = nextSeat(room, room.currentTurnIndex, step);
  setTurnDeadline(room, config, now, startsAt);
  const p = currentPlayer(room);
  if (p) pushEvent(events, "turn", `轮到 ${p.name} 出牌（${room.turnDurationSec} 秒）`, p.id, startsAt);
}

/**
 * 随机重排玩家座位顺序（Fisher–Yates），并依次写入新的 seat 序号。
 * 每次开启新牌局调用一次，让所有玩家的座位都重新随机。
 */
export function shuffleSeats<T extends { seat: number }>(players: T[], rng: () => number = Math.random): T[] {
  const shuffled = players.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  shuffled.forEach((p, idx) => { p.seat = idx; });
  return shuffled;
}

export function startGame(room: Room, config: SystemConfig, now: number, rng: () => number = Math.random): { room: Room; events: GameEvent[]; error?: string } {
  const next = clone(room);
  const events: GameEvent[] = [];
  const cap = ROOM_CAPACITY[next.type];
  if (next.status === "playing") return { room, events, error: "牌局已开始" };
  if (next.players.length < cap.min || next.players.length > cap.max) {
    return { room, events, error: `${next.type === "normal" ? "普通" : "聚会"}房需要 ${cap.min}~${cap.max} 人` };
  }
  const unready = next.players.filter((p) => p.id !== next.hostId && !p.ready);
  if (unready.length > 0) {
    return {
      room,
      events,
      error: `还有 ${unready.length} 位玩家未准备（${unready.map((p) => p.name).join("、")}），等大家准备好再开始吧`,
    };
  }

  // 每一局开局都随机打乱一次座位顺序（同时决定先手玩家）
  next.players = shuffleSeats(next.players, rng);

  let deck = createDeck(next.type, rng);
  next.players.forEach((p, idx) => {
    p.seat = idx;
    p.hand = [];
    p.ready = false;
    p.unoCalledAt = null;
    p.restrictedTurns = 0;
    for (let i = 0; i < cap.handSize; i++) {
      const res = drawFromDeck(deck, [], rng);
      if (res.card) {
        p.hand.push(res.card);
        deck = res.deck;
      }
    }
  });
  const start = pickStartingCard(deck, []);
  next.deck = start.deck;
  next.discard = start.discard;
  next.status = "playing";
  next.phase = "awaiting_play";
  next.currentTurnIndex = 0;
  next.direction = 1;
  next.pendingColor = null;
  next.unoWindow = null;
  next.roulette = null;
  next.paused = false;
  next.pausedAt = null;
  next.pauseVote = null;
  next.pauseUsedIds = [];
  next.tableStartedAt = now;
  next.tableDurationMs = (next.type === "party" ? config.partyTableMinutes : config.defaultTableMinutes) * 60_000;
  next.lastActivityAt = now;
  next.version += 1;
  setTurnDeadline(next, config, now, now);
  pushEvent(events, "start", "牌局开始！", undefined, now);
  return { room: next, events };
}

/** 房间内最多保留的对局记录条数（只存在房间数据里，房间销毁即清除） */
export const MATCH_HISTORY_LIMIT = 30;

/** 把一局的结算结果追加到房间对局记录（保持按时间正序，超出上限丢弃最旧一条） */
function recordMatch(
  room: Room,
  reason: MatchRecord["reason"],
  winnerId: string | null,
  now: number,
  beforeScores?: Map<string, number>,
) {
  const history = room.matchHistory ?? [];
  const prevNo = history.length > 0 ? history[history.length - 1].no : 0;
  const startedAt = room.tableStartedAt ?? now;
  const players = room.players
    .map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      score: p.score,
      delta: p.score - (beforeScores?.get(p.id) ?? p.score),
      handCount: p.hand.length,
      isWinner: p.id === winnerId,
    }))
    .sort((a, b) => {
      if (a.isWinner !== b.isWinner) return a.isWinner ? -1 : 1;
      return b.score - a.score;
    });
  const winner = winnerId ? room.players.find((p) => p.id === winnerId) ?? null : null;
  const record: MatchRecord = {
    id: `match_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    no: prevNo + 1,
    startedAt,
    endedAt: now,
    durationMs: Math.max(0, now - startedAt),
    reason,
    winnerId: winner?.id ?? null,
    winnerName: winner?.name ?? null,
    players,
  };
  room.matchHistory = [...history, record].slice(-MATCH_HISTORY_LIMIT);
}

function finishGame(room: Room, winnerId: string, now: number, events: GameEvent[]) {
  const beforeScores = new Map(room.players.map((p) => [p.id, p.score]));
  const winner = room.players.find((p) => p.id === winnerId);
  let bonus = 100;
  for (const p of room.players) {
    if (p.id === winnerId) continue;
    const sum = p.hand.reduce((acc, c) => acc + cardScore(c), 0);
    bonus += sum;
    p.score = Math.max(0, p.score - Math.round(sum * 0.5));
  }
  if (winner) winner.score += bonus;
  room.phase = "finished";
  room.status = "finished";
  room.turnDeadlineMs = null;
  room.turnStartsAt = null;
  room.unoWindow = null;
  room.roulette = null;
  room.paused = false;
  room.pausedAt = null;
  room.pauseVote = null;
  // 对局结束：其他玩家默认已准备，方便房主直接「再来一局」
  for (const p of room.players) p.ready = p.id !== room.hostId;
  recordMatch(room, "win", winnerId, now, beforeScores);
  room.lastActivityAt = now;
  room.version += 1;
  pushEvent(events, "finish", `${winner?.name ?? "玩家"} 获胜，获得 ${bonus} 分！`, winnerId, now, { amount: bonus });
}

/** 结算命运转盘：按结果罚摸、写入事件，并把完整的出牌时间交还给被触发的玩家 */
function settleRoulette(
  room: Room,
  config: SystemConfig,
  r: RouletteState,
  now: number,
  rng: () => number,
  events: GameEvent[],
) {
  const victim = room.players.find((p) => p.id === r.playerId) ?? null;
  const outcome = r.result ?? "safe";
  const penalty = roulettePenalty(outcome);
  let drawn = 0;
  if (victim && penalty > 0) {
    drawn = drawCards(room, victim, penalty, rng);
    victim.unoCalledAt = null;
    if (room.unoWindow?.playerId === victim.id) room.unoWindow.resolved = true;
  }
  r.settled = true;
  r.settledAt = now;
  const label = rouletteOutcomeLabel(outcome);
  const name = victim?.name ?? "玩家";
  const message = penalty > 0
    ? `命运转盘：${name} 抽中 ${label}，摸 ${drawn} 张牌`
    : `命运转盘：${name} 抽中安全，逃过一劫！`;
  pushEvent(events, "roulette_result", message, victim?.id, now, { outcome, amount: drawn, targetId: victim?.id });
  if (victim && room.phase === "awaiting_play" && currentPlayer(room)?.id === victim.id) {
    // 倒计时从结算这一刻起算，保证被触发的玩家拥有完整出牌时间（即使结算被延迟触发）
    setTurnDeadline(room, config, now, now);
  }
}

/** 惰性超时结算：桌时到期、UNO 窗口过期与阶段切换、出牌超时 */
export function applyTimeout(
  room: Room,
  config: SystemConfig,
  now: number,
  rng: () => number = Math.random,
): { room: Room; events: GameEvent[] } {
  if (room.status !== "playing" || room.phase === "finished") {
    return { room, events: [] };
  }
  // 暂停期间冻结所有计时与超时
  if (room.paused) return { room, events: [] };
  const next = clone(room);
  const events: GameEvent[] = [];
  let changed = false;

  if (next.tableStartedAt !== null && now > next.tableStartedAt + next.tableDurationMs) {
    next.phase = "finished";
    next.status = "finished";
    next.turnDeadlineMs = null;
    next.turnStartsAt = null;
    next.unoWindow = null;
    next.roulette = null;
    next.paused = false;
    next.pausedAt = null;
    next.pauseVote = null;
    for (const p of next.players) p.ready = p.id !== next.hostId;
    recordMatch(next, "timeout", null, now);
    next.lastActivityAt = now;
    next.version += 1;
    pushEvent(events, "table_expired", "本桌时长已到，点击「再来一局」开始新一局", undefined, now);
    return { room: next, events };
  }

  // UNO 窗口：先到达窗口截止时关闭窗口，再等到 turnStartsAt（含功能牌展示锁）才把回合交还给下家
  const win = next.unoWindow;
  if (win) {
    if (!win.resolved && now >= win.deadlineMs) {
      win.resolved = true;
      changed = true;
      pushEvent(events, "uno_window_closed", "UNO 窗口已结束", win.playerId, now);
    }
    if (next.phase === "uno_window" && now >= (next.turnStartsAt ?? win.deadlineMs)) {
      next.phase = "awaiting_play";
      changed = true;
      if (next.turnDeadlineMs === null) setTurnDeadline(next, config, now, now);
    }
  } else if (next.phase === "uno_window") {
    next.phase = "awaiting_play";
    changed = true;
    setTurnDeadline(next, config, now, now);
  }

  // 命运转盘：等待点击超时后自动开转；指针转满 3 秒后结算罚摸（功能牌展示/UNO 窗口期间冻结）
  const roulette = next.phase === "awaiting_play" ? pendingRoulette(next) : null;
  if (roulette) {
    const victim = next.players.find((p) => p.id === roulette.playerId);
    if (roulette.result === null && now >= roulette.readyDeadlineMs) {
      roulette.result = rollRoulette(rng);
      roulette.startedAt = now;
      roulette.resolveAt = now + ROULETTE_SPIN_MS;
      roulette.auto = true;
      next.turnDeadlineMs = null;
      next.turnStartsAt = null;
      changed = true;
      pushEvent(
        events,
        "roulette_spin",
        `${victim?.name ?? "玩家"} 超时未操作，命运转盘自动开转…`,
        roulette.playerId,
        now,
      );
    }
    if (roulette.result !== null && roulette.resolveAt !== null && now >= roulette.resolveAt) {
      settleRoulette(next, config, roulette, now, rng, events);
      changed = true;
    }
  }

  if (next.phase === "awaiting_play" && next.turnDeadlineMs !== null && now > next.turnDeadlineMs
    && !pendingRoulette(next)) {
    const player = currentPlayer(next);
    if (player) {
      const drawn = drawCards(next, player, config.timeoutPenaltyDraw, rng);
      player.restrictedTurns = Math.max(player.restrictedTurns, 1);
      player.unoCalledAt = null;
      changed = true;
      pushEvent(events, "timeout", `${player.name} 超时，罚摸 ${drawn} 张，下次出牌限时 ${config.restrictedTurnSeconds} 秒`, player.id, now, { amount: drawn });
      if (next.unoWindow?.playerId === player.id) {
        next.unoWindow = null;
      }
    }
    // 回合因超时结束，清掉可能残留的已结算转盘记录
    next.roulette = null;
    // 每次操作后延迟 1 秒缓冲，再开始下一回合倒计时
    advanceTurn(next, config, now, 0, events, now + TURN_BUFFER_MS);
    changed = true;
  }

  if (changed) {
    next.lastActivityAt = now;
    next.version += 1;
  }
  return { room: next, events };
}

export function playCard(
  room: Room,
  config: SystemConfig,
  playerId: string,
  cardId: string,
  chosenColor: CardColor | undefined,
  now: number,
  rng: () => number = Math.random,
): { room: Room; events: GameEvent[]; error?: string } {
  const timed = applyTimeout(room, config, now, rng);
  const next = clone(timed.room);
  const events = timed.events;
  if (next.paused) {
    return { room: timed.room, events, error: "对局已暂停，请等待恢复" };
  }
  if (next.status !== "playing" || next.phase !== "awaiting_play") {
    return { room: timed.room, events, error: "当前不在出牌阶段" };
  }
  if (now < (next.turnStartsAt ?? 0)) {
    return { room: timed.room, events, error: "上一手牌结算中，请稍候片刻" };
  }
  if (pendingRoulette(next)) {
    return { room: timed.room, events, error: "命运转盘还没结束，请先完成转盘" };
  }
  const actor = currentPlayer(next);
  if (!actor || actor.id !== playerId) {
    return { room: timed.room, events, error: "还没轮到你出牌" };
  }
  const idx = actor.hand.findIndex((c) => c.id === cardId);
  if (idx === -1) return { room: timed.room, events, error: "手中没有这张牌" };
  const card = actor.hand[idx];
  if (!isPlayable(card, next)) return { room: timed.room, events, error: "这张牌不符合出牌规则" };
  if (card.color === "wild" && (!chosenColor || !FOUR_COLORS.includes(chosenColor))) {
    return { room: timed.room, events, error: "万能牌必须指定颜色" };
  }

  actor.hand.splice(idx, 1);
  next.discard.push(card);
  next.roulette = null;
  if (actor.restrictedTurns > 0) actor.restrictedTurns -= 1;
  actor.unoCalledAt = null;
  pushEvent(events, "play", `${actor.name} 打出了 ${card.value}`, actor.id, now, {
    card: { ...card },
    chosenColor: card.color === "wild" ? chosenColor : undefined,
  });

  // 出完最后一张牌直接获胜：不触发后续功能牌 / 转盘 / UNO 窗口
  if (actor.hand.length === 0) {
    finishGame(next, actor.id, now, events);
    return { room: next, events };
  }

  const willUnoWindow = actor.hand.length === 1;
  const windowMs = unoWindowMs(config);
  const targeted = isTargetedCard(card);
  // 功能牌命中玩家：3 秒展示 + 2 秒淡出（5 秒内所有人不可操作）；普通出牌：1 秒缓冲
  // UNO 窗口至少需要等满 3 秒窗口期
  let lockMs = targeted ? EFFECT_SHOWCASE_MS : TURN_BUFFER_MS;
  if (willUnoWindow) lockMs = Math.max(lockMs, windowMs);
  const turnStart = now + lockMs;

  if (card.color === "wild") {
    next.pendingColor = chosenColor!;
  } else {
    next.pendingColor = null;
  }

  let skipCount = 0;
  const immediateNext = next.players[nextSeat(next, next.currentTurnIndex, next.direction)];
  const nextPlayerId = immediateNext?.id;
  const twoPlayers = next.players.length === 2;

  if (card.value === "reverse") {
    next.direction = next.direction === 1 ? -1 : 1;
    pushEvent(events, "reverse", "方向反转！", undefined, now, { direction: next.direction });
    // 2 人局反转也仅翻转方向并正常轮到对手，不再额外获得连续出牌回合
  } else if (card.value === "skip") {
    // 多人局跳过下一位；2 人局只结束当前玩家回合，避免同一玩家连续出牌
    if (!twoPlayers) skipCount = 1;
    pushEvent(events, "skip", twoPlayers ? "跳过牌：当前回合结束" : "跳过下一位！", undefined, now, { targetId: nextPlayerId });
  } else if (card.value === "draw2" || card.value === "wild4") {
    const penalty = card.value === "draw2" ? 2 : 4;
    if (immediateNext) {
      const drawn = drawCards(next, immediateNext, penalty, rng);
      immediateNext.restrictedTurns = Math.max(immediateNext.restrictedTurns, 1);
      immediateNext.unoCalledAt = null;
      pushEvent(events, "penalty_draw", `${immediateNext.name} 被加牌 ${drawn} 张，下次出牌限时 ${config.restrictedTurnSeconds} 秒`, immediateNext.id, now, { targetId: immediateNext.id, amount: drawn });
      if (next.unoWindow && next.unoWindow.playerId === immediateNext.id && !next.unoWindow.resolved) {
        next.unoWindow.resolved = true;
        pushEvent(events, "uno_window_closed", `${immediateNext.name} 被加牌，UNO 窗口已关闭`, immediateNext.id, now);
      }
    }
    // 2 人局被加牌者摸牌后仍轮到其出牌（受限 5 秒），而不是让出牌者连续行动
    if (!twoPlayers) skipCount = 1;
  } else if (card.value === "roulette") {
    // 下一位玩家被送上命运转盘：先等待功能牌展示结束，再开始其转盘操作
    if (immediateNext) {
      next.roulette = {
        playerId: immediateNext.id,
        openedAt: now,
        readyDeadlineMs: turnStart + ROULETTE_READY_MS,
        result: null,
        startedAt: null,
        resolveAt: null,
        settled: false,
        settledAt: null,
      };
      pushEvent(events, "roulette_open", `${actor.name} 打出了俄罗斯转盘！${immediateNext.name} 被送上转盘`, immediateNext.id, now, { targetId: immediateNext.id, card: { ...card } });
    }
  }

  if (willUnoWindow) {
    // 按效果结算后的方向，当前出牌者的下家才有审判权
    const judgeId = next.players[nextSeat(next, next.currentTurnIndex, next.direction)]?.id;
    if (next.unoWindow && !next.unoWindow.resolved) {
      next.unoWindow.resolved = true;
      pushEvent(events, "uno_window_closed", "上一个 UNO 窗口已关闭", next.unoWindow.playerId, now);
    }
    next.unoWindow = {
      playerId: actor.id,
      openedAt: now,
      deadlineMs: now + windowMs,
      challengedBy: [],
      resolved: false,
      judgeId,
    };
    pushEvent(events, "uno_window_open", `${actor.name} 只剩 1 张牌，请拍下 UNO！`, actor.id, now);
  } else {
    next.unoWindow = null;
  }

  advanceTurn(next, config, now, skipCount, events, turnStart);
  if (willUnoWindow) {
    // UNO 窗口期间暂停回合操作，窗口结束后才轮到下家
    next.phase = "uno_window";
    next.turnStartsAt = turnStart;
  }
  next.lastActivityAt = now;
  next.version += 1;
  return { room: next, events };
}

export function drawCard(
  room: Room,
  config: SystemConfig,
  playerId: string,
  now: number,
  rng: () => number = Math.random,
): { room: Room; events: GameEvent[]; error?: string } {
  const timed = applyTimeout(room, config, now, rng);
  const next = clone(timed.room);
  const events = timed.events;
  if (next.paused) {
    return { room: timed.room, events, error: "对局已暂停，请等待恢复" };
  }
  if (next.status !== "playing" || next.phase !== "awaiting_play") {
    return { room: timed.room, events, error: "当前不在出牌阶段" };
  }
  if (now < (next.turnStartsAt ?? 0)) {
    return { room: timed.room, events, error: "上一手牌结算中，请稍候片刻" };
  }
  if (pendingRoulette(next)) {
    return { room: timed.room, events, error: "命运转盘还没结束，请先完成转盘" };
  }
  const actor = currentPlayer(next);
  if (!actor || actor.id !== playerId) {
    return { room: timed.room, events, error: "还没轮到你" };
  }
  const drawn = drawCards(next, actor, 1, rng);
  next.roulette = null;
  actor.unoCalledAt = null;
  pushEvent(events, "draw", `${actor.name} 摸了 ${drawn} 张牌并结束回合`, actor.id, now, { amount: drawn });
  advanceTurn(next, config, now, 0, events, now + TURN_BUFFER_MS);
  next.lastActivityAt = now;
  next.version += 1;
  return { room: next, events };
}

/** 被触发的玩家点击「开始」：服务端权威确定转盘结果并开始 3 秒转动 */
export function spinRoulette(
  room: Room,
  config: SystemConfig,
  playerId: string,
  now: number,
  rng: () => number = Math.random,
): { room: Room; events: GameEvent[]; error?: string } {
  const timed = applyTimeout(room, config, now, rng);
  const next = clone(timed.room);
  const events = timed.events;
  if (next.paused) {
    return { room: timed.room, events, error: "对局已暂停，请等待恢复" };
  }
  if (next.status !== "playing" || next.phase !== "awaiting_play") {
    return { room: timed.room, events, error: "当前不在出牌阶段" };
  }
  if (now < (next.turnStartsAt ?? 0)) {
    return { room: timed.room, events, error: "功能牌展示中，请稍候片刻" };
  }
  const r = next.roulette;
  if (!r || r.settled) return { room: timed.room, events, error: "当前没有待转动的命运转盘" };
  if (r.playerId !== playerId) return { room: timed.room, events, error: "只有被转盘选中的玩家才能转动指针" };
  if (r.result !== null) return { room: timed.room, events, error: "转盘已经在转动中" };

  const player = next.players.find((p) => p.id === playerId);
  r.result = rollRoulette(rng);
  r.startedAt = now;
  r.resolveAt = now + ROULETTE_SPIN_MS;
  next.turnDeadlineMs = null;
  next.turnStartsAt = null;
  next.lastActivityAt = now;
  next.version += 1;
  pushEvent(events, "roulette_spin", `${player?.name ?? "玩家"} 转动了命运转盘…`, playerId, now);
  return { room: next, events };
}

/** 被触发的玩家确认转盘结果后关闭弹窗（清除已结算的转盘记录） */
export function dismissRoulette(
  room: Room,
  playerId: string,
  now: number,
): { room: Room; events: GameEvent[]; error?: string } {
  const r = room.roulette;
  if (!r || r.playerId !== playerId) return { room, events: [], error: "没有可关闭的命运转盘" };
  if (!r.settled) return { room, events: [], error: "命运转盘还没结束" };
  const next = clone(room);
  next.roulette = null;
  next.lastActivityAt = now;
  next.version += 1;
  return { room: next, events: [] };
}

export function callUno(
  room: Room,
  config: SystemConfig,
  playerId: string,
  now: number,
): { room: Room; events: GameEvent[]; error?: string } {
  const timed = applyTimeout(room, config, now);
  const next = clone(timed.room);
  const events = timed.events;
  if (next.paused) return { room: timed.room, events, error: "对局已暂停，请等待恢复" };
  const win = next.unoWindow;
  if (!win || win.resolved || win.playerId !== playerId || now > win.deadlineMs) {
    return { room: timed.room, events, error: "当前没有可拍 UNO 的窗口" };
  }
  const player = next.players.find((p) => p.id === playerId);
  if (!player || player.hand.length !== 1) {
    return { room: timed.room, events, error: "只有剩最后 1 张牌时才能拍 UNO" };
  }
  player.unoCalledAt = now;
  next.version += 1;
  pushEvent(events, "uno_called", `${player.name} 成功拍下 UNO！`, playerId, now);
  return { room: next, events };
}

export function challengeUno(
  room: Room,
  config: SystemConfig,
  challengerId: string,
  targetId: string,
  now: number,
  rng: () => number = Math.random,
): { room: Room; events: GameEvent[]; error?: string } {
  const timed = applyTimeout(room, config, now, rng);
  const next = clone(timed.room);
  const events = timed.events;
  if (next.paused) return { room: timed.room, events, error: "对局已暂停，请等待恢复" };
  const win = next.unoWindow;
  if (!win || win.resolved || now > win.deadlineMs) {
    return { room: timed.room, events, error: "审判窗口已关闭" };
  }
  if (win.playerId !== targetId) {
    return { room: timed.room, events, error: "审判目标不正确" };
  }
  if (challengerId === targetId) {
    return { room: timed.room, events, error: "不能审判自己" };
  }
  if (win.judgeId && challengerId !== win.judgeId) {
    return { room: timed.room, events, error: "只有下家可以审判" };
  }
  if (win.challengedBy.includes(challengerId)) {
    return { room: timed.room, events, error: "同一窗口每人只能审判一次" };
  }
  const target = next.players.find((p) => p.id === targetId);
  const challenger = next.players.find((p) => p.id === challengerId);
  if (!target || !challenger) return { room: timed.room, events, error: "玩家不在房间内" };

  win.challengedBy.push(challengerId);
  win.resolved = true;
  const calledInTime = target.unoCalledAt !== null && target.unoCalledAt <= win.deadlineMs;

  if (calledInTime) {
    const drawn = drawCards(next, challenger, config.wrongChallengePenaltyDraw, rng);
    challenger.restrictedTurns = Math.max(challenger.restrictedTurns, 1);
    pushEvent(events, "challenge_failed", `${challenger.name} 审判失败（${target.name} 已拍 UNO），罚摸 ${drawn} 张`, challengerId, now, { amount: drawn });
  } else {
    const drawn = drawCards(next, target, config.unoPenaltyDraw, rng);
    target.restrictedTurns = Math.max(target.restrictedTurns, 1);
    target.unoCalledAt = null;
    pushEvent(events, "challenge_success", `${challenger.name} 审判成功！${target.name} 未拍 UNO，罚摸 ${drawn} 张`, targetId, now, { amount: drawn });
  }
  next.version += 1;
  return { room: next, events };
}

/** 等待开局 / 对局结束阶段：非房主玩家切换准备状态（房主无需准备） */
export function setReady(
  room: Room,
  playerId: string,
  ready: boolean,
  now: number,
): { room: Room; events: GameEvent[]; error?: string } {
  if (room.status !== "waiting" && room.status !== "finished") {
    return { room, events: [], error: "牌局进行中，无法修改准备状态" };
  }
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return { room, events: [], error: "你不在该房间内" };
  if (player.id === room.hostId) {
    return { room, events: [], error: "房主无需准备，可以直接开始牌局" };
  }
  const next = clone(room);
  const target = next.players.find((p) => p.id === playerId)!;
  const nextReady = Boolean(ready);
  if (Boolean(target.ready) === nextReady) return { room: next, events: [] };
  target.ready = nextReady;
  next.version += 1;
  next.lastActivityAt = now;
  return {
    room: next,
    events: [{
      type: "ready",
      message: nextReady ? `${target.name} 已准备` : `${target.name} 取消了准备`,
      playerId,
      createdAt: now,
    }],
  };
}

function finalizePauseVote(room: Room, now: number, events: GameEvent[]) {
  const vote = room.pauseVote;
  if (!vote) return;
  if (vote.kind === "pause") {
    room.paused = true;
    room.pausedAt = now;
    pushEvent(events, "pause", "所有玩家同意，对局已暂停", vote.requesterId, now);
  } else {
    const pausedAt = room.pausedAt ?? now;
    const delta = Math.max(0, now - pausedAt);
    room.paused = false;
    room.pausedAt = null;
    // 恢复后把暂停时长顺延到所有倒计时，保证暂停前后剩余时间不变
    if (room.tableStartedAt !== null) room.tableStartedAt += delta;
    if (room.turnStartsAt != null) room.turnStartsAt += delta;
    if (room.turnDeadlineMs != null) room.turnDeadlineMs += delta;
    if (room.unoWindow) {
      room.unoWindow.openedAt += delta;
      room.unoWindow.deadlineMs += delta;
    }
    if (room.roulette) {
      const r = room.roulette;
      r.openedAt += delta;
      r.readyDeadlineMs += delta;
      if (r.startedAt != null) r.startedAt += delta;
      if (r.resolveAt != null) r.resolveAt += delta;
      if (r.settledAt != null) r.settledAt += delta;
    }
    pushEvent(events, "resume", "所有玩家同意，对局继续", vote.requesterId, now);
  }
  room.pauseVote = null;
}

/** 发起暂停 / 恢复继续表决：需要除发起人以外的其他玩家全票同意 */
export function requestPause(
  room: Room,
  playerId: string,
  kind: "pause" | "resume",
  now: number,
): { room: Room; events: GameEvent[]; error?: string } {
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return { room, events: [], error: "你不在该房间内" };
  if (room.status !== "playing" || room.phase === "finished") {
    return { room, events: [], error: "当前不在牌局中，无法暂停" };
  }
  if (room.pauseVote) return { room, events: [], error: "已有暂停表决正在进行，请等待表决结束" };
  if (kind === "pause") {
    if (room.paused) return { room, events: [], error: "对局已经处于暂停状态" };
    if ((room.pauseUsedIds ?? []).includes(playerId)) {
      return { room, events: [], error: "本局你已经使用过一次暂停申请" };
    }
  } else {
    if (!room.paused) return { room, events: [], error: "对局没有处于暂停状态" };
  }
  const next = clone(room);
  const events: GameEvent[] = [];
  if (kind === "pause") next.pauseUsedIds = [...(next.pauseUsedIds ?? []), playerId];
  next.pauseVote = { requesterId: playerId, kind, approvals: [], createdAt: now };
  const others = next.players.filter((p) => p.id !== playerId).map((p) => p.id);
  if (others.length === 0) {
    finalizePauseVote(next, now, events);
  } else {
    pushEvent(
      events,
      kind === "pause" ? "pause_vote_started" : "resume_vote_started",
      kind === "pause"
        ? `${player.name} 申请暂停对局，等待其他玩家同意（0/${others.length}）`
        : `${player.name} 申请恢复继续，等待其他玩家同意（0/${others.length}）`,
      playerId,
      now,
    );
  }
  next.version += 1;
  next.lastActivityAt = now;
  return { room: next, events };
}

/** 其他玩家对暂停 / 恢复表决投票：全票同意才生效，任一人拒绝则本次表决失败 */
export function votePause(
  room: Room,
  voterId: string,
  approve: boolean,
  now: number,
): { room: Room; events: GameEvent[]; error?: string } {
  const vote = room.pauseVote;
  if (!vote) return { room, events: [], error: "当前没有正在进行的暂停表决" };
  const voter = room.players.find((p) => p.id === voterId);
  if (!voter) return { room, events: [], error: "你不在该房间内" };
  if (voterId === vote.requesterId) return { room, events: [], error: "发起人无需重复表决" };
  if (vote.approvals.includes(voterId)) return { room, events: [], error: "你已经表决过了" };
  const next = clone(room);
  const events: GameEvent[] = [];
  const current = next.pauseVote!;
  const label = current.kind === "pause" ? "暂停" : "恢复";
  if (!approve) {
    next.pauseVote = null;
    pushEvent(events, current.kind === "pause" ? "pause_vote_failed" : "resume_vote_failed", `${voter.name} 拒绝了${label}申请，表决未通过`, voterId, now);
    next.version += 1;
    next.lastActivityAt = now;
    return { room: next, events };
  }
  current.approvals.push(voterId);
  const others = next.players.filter((p) => p.id !== current.requesterId).map((p) => p.id);
  if (others.every((id) => current.approvals.includes(id))) {
    finalizePauseVote(next, now, events);
  } else {
    pushEvent(
      events,
      "pause_vote_progress",
      `${voter.name} 同意了${label}申请（${current.approvals.length}/${others.length}）`,
      voterId,
      now,
    );
  }
  next.version += 1;
  next.lastActivityAt = now;
  return { room: next, events };
}

/** 有玩家离开时整理暂停表决：发起人离开则取消表决；若剩余其他玩家已全部同意则直接生效 */
export function reconcilePauseVoteOnLeave(room: Room, leavingId: string, now: number, events: GameEvent[]) {
  const vote = room.pauseVote;
  if (!vote) return;
  if (vote.requesterId === leavingId) {
    room.pauseVote = null;
    pushEvent(events, "pause_vote_failed", "发起人已离开房间，表决已取消", leavingId, now);
    return;
  }
  const others = room.players.filter((p) => p.id !== vote.requesterId).map((p) => p.id);
  if (others.length === 0 || others.every((id) => vote.approvals.includes(id))) {
    finalizePauseVote(room, now, events);
  }
}

export function kickPlayer(
  room: Room,
  _config: SystemConfig,
  hostId: string,
  targetId: string,
  now: number,
): { room: Room; events: GameEvent[]; error?: string; code?: string } {  if (room.hostId !== hostId) return { room, events: [], error: "只有房主可以请人出去" };
  if (hostId === targetId) return { room, events: [], error: "不能踢出自己" };
  if (room.status === "playing") {
    return { room, events: [], error: "游戏进行中，不能请人出去哦~", code: "GAME_IN_PROGRESS" };
  }
  const target = room.players.find((p) => p.id === targetId);
  if (!target) return { room, events: [], error: "该玩家不在房间内" };

  const next = clone(room);
  const events: GameEvent[] = [];
  next.players = next.players.filter((p) => p.id !== targetId);
  if (!next.kickedIds.includes(targetId)) next.kickedIds.push(targetId);
  next.players.forEach((p, i) => { p.seat = i; });
  if (next.unoWindow?.playerId === targetId) next.unoWindow = null;
  pushEvent(events, "kick", `${target.name} 已被房主请出房间`, targetId, now);
  next.version += 1;
  next.lastActivityAt = now;
  return { room: next, events };
}

export function transferHost(room: Room, leavingId: string): Room {
  if (room.hostId !== leavingId) return room;
  const next = clone(room);
  const remaining = next.players.find((p) => p.id !== leavingId);
  next.hostId = remaining?.id ?? "";
  return next;
}

export function buildRoomSnapshot(room: Room, viewerId: string | null, config: SystemConfig, stickers: Sticker[]): PersonalSnapshot {
  const cur = currentPlayer(room);
  const me = room.players.find((p) => p.id === viewerId) ?? null;
  const base: RoomSnapshot = {
    code: room.code,
    type: room.type,
    status: room.status,
    phase: room.phase,
    hostId: room.hostId,
    playerCount: room.players.length,
    maxPlayers: ROOM_CAPACITY[room.type].max,
    hasPassword: room.passwordHash !== null,
    players: room.players.map((p) => ({
      id: p.id, name: p.name, avatar: p.avatar, seat: p.seat,
      cardCount: p.hand.length, score: p.score, isHost: p.id === room.hostId,
      ready: Boolean(p.ready),
      unoCalled: p.unoCalledAt !== null, restricted: p.restrictedTurns > 0,
    })),
    currentTurnPlayerId: room.phase === "awaiting_play" ? cur?.id ?? null : null,
    turnDeadlineMs: room.turnDeadlineMs,
    turnStartsAt: room.turnStartsAt ?? null,
    turnDurationSec: room.turnDurationSec,
    topCard: topCard(room),
    discardCount: room.discard.length,
    pendingColor: room.pendingColor,
    direction: room.direction,
    unoWindow: room.unoWindow,
    paused: Boolean(room.paused),
    pausedAt: room.pausedAt ?? null,
    pauseVote: room.pauseVote ? { ...room.pauseVote, approvals: [...room.pauseVote.approvals] } : null,
    pauseUsedIds: [...(room.pauseUsedIds ?? [])],
    roulette: room.roulette ? { ...room.roulette } : null,
    chat: room.chat.slice(-100),
    recentEvents: (room.recentEvents ?? []).slice(-40),
    matchHistory: (room.matchHistory ?? []).map((m) => ({
      ...m,
      players: m.players.map((p) => ({ ...p })),
    })),
    tableStartedAt: room.tableStartedAt,
    tableDurationMs: room.tableDurationMs,
    version: room.version,
    serverNow: Date.now(),
  };
  return {
    ...base,
    myId: viewerId ?? "",
    myHand: viewerId ? me?.hand ?? [] : [],
    myConfig: normalizeConfig(config),
    stickers: stickers.filter((s) => s.enabled).sort((a, b) => a.sortOrder - b.sortOrder),
  };
}
