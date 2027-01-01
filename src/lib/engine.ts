import { createDeck, drawFromDeck, pickStartingCard } from "./deck";
import { ROOM_CAPACITY, normalizeConfig } from "./config";
import {
  ROULETTE_READY_MS, ROULETTE_SPIN_MS, rollRoulette, rouletteOutcomeLabel, roulettePenalty,
} from "./roulette";
import type {
  Card, CardColor, GameEvent, PersonalSnapshot, Player, Room, RoomSnapshot, RouletteState,
  Sticker, SystemConfig,
} from "./types";

const FOUR_COLORS: CardColor[] = ["red", "yellow", "blue", "green"];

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

function setTurnDeadline(room: Room, config: SystemConfig, now: number) {
  const player = currentPlayer(room);
  if (!player || room.phase === "finished") {
    room.turnDeadlineMs = null;
    room.turnDurationSec = config.normalTurnSeconds;
    return;
  }
  const pending = pendingRoulette(room);
  if (pending && pending.playerId === player.id && pending.result === null) {
    // 等待被触发玩家点击「开始」：倒计时用作等待截止时间
    room.turnDurationSec = Math.max(1, Math.round(ROULETTE_READY_MS / 1000));
    room.turnDeadlineMs = pending.readyDeadlineMs;
    return;
  }
  const restricted = player.restrictedTurns > 0;
  room.turnDurationSec = restricted ? config.restrictedTurnSeconds : config.normalTurnSeconds;
  room.turnDeadlineMs = now + room.turnDurationSec * 1000;
}

/** 推进到下一个有效回合，skipCount=1 表示跳过一位 */
export function advanceTurn(room: Room, config: SystemConfig, now: number, skipCount = 0, events: GameEvent[] = []): void {
  if (room.players.length < ROOM_CAPACITY[room.type].min || room.phase === "finished") {
    room.turnDeadlineMs = null;
    return;
  }
  let step = room.direction;
  for (let i = 0; i < skipCount; i++) {
    step += room.direction;
  }
  room.currentTurnIndex = nextSeat(room, room.currentTurnIndex, step);
  setTurnDeadline(room, config, now);
  const p = currentPlayer(room);
  if (p) pushEvent(events, "turn", `轮到 ${p.name} 出牌（${room.turnDurationSec} 秒）`, p.id, now);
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
  next.tableStartedAt = now;
  next.tableDurationMs = (next.type === "party" ? config.partyTableMinutes : config.defaultTableMinutes) * 60_000;
  next.lastActivityAt = now;
  next.version += 1;
  setTurnDeadline(next, config, now);
  pushEvent(events, "start", "牌局开始！", undefined, now);
  return { room: next, events };
}

function finishGame(room: Room, winnerId: string, now: number, events: GameEvent[]) {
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
  room.unoWindow = null;
  room.roulette = null;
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
    setTurnDeadline(room, config, now);
  }
}

/** 惰性超时结算：桌时到期、UNO 窗口过期、出牌超时 */
export function applyTimeout(
  room: Room,
  config: SystemConfig,
  now: number,
  rng: () => number = Math.random,
): { room: Room; events: GameEvent[] } {
  if (room.status !== "playing" || room.phase === "finished") {
    return { room, events: [] };
  }
  const next = clone(room);
  const events: GameEvent[] = [];
  let changed = false;

  if (next.tableStartedAt !== null && now > next.tableStartedAt + next.tableDurationMs) {
    next.phase = "finished";
    next.status = "finished";
    next.turnDeadlineMs = null;
    next.unoWindow = null;
    next.roulette = null;
    next.version += 1;
    pushEvent(events, "table_expired", "本桌时长已到，房主可续桌或结算", undefined, now);
    return { room: next, events };
  }

  if (next.unoWindow && !next.unoWindow.resolved && now > next.unoWindow.deadlineMs) {
    next.unoWindow.resolved = true;
    changed = true;
    pushEvent(events, "uno_window_closed", "UNO 审判窗口已关闭", next.unoWindow.playerId, now);
  }

  // 命运转盘：等待点击超时后自动开转；指针转满 3 秒后结算罚摸
  const roulette = pendingRoulette(next);
  if (roulette) {
    const victim = next.players.find((p) => p.id === roulette.playerId);
    if (roulette.result === null && now >= roulette.readyDeadlineMs) {
      roulette.result = rollRoulette(rng);
      roulette.startedAt = now;
      roulette.resolveAt = now + ROULETTE_SPIN_MS;
      roulette.auto = true;
      next.turnDeadlineMs = null;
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
        next.unoWindow.resolved = true;
      }
    }
    // 回合因超时结束，清掉可能残留的已结算转盘记录
    next.roulette = null;
    advanceTurn(next, config, now, 0, events);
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
  if (next.status !== "playing" || next.phase !== "awaiting_play") {
    return { room: timed.room, events, error: "当前不在出牌阶段" };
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

  if (actor.hand.length === 1) {
    // 若上一个 UNO 窗口尚未结算，先按安全关闭，避免窗口被覆盖导致审判丢失
    if (next.unoWindow && !next.unoWindow.resolved) {
      next.unoWindow.resolved = true;
      pushEvent(events, "uno_window_closed", "上一个 UNO 审判窗口已关闭", next.unoWindow.playerId, now);
    }
    next.unoWindow = {
      playerId: actor.id,
      openedAt: now,
      deadlineMs: now + config.unoWindowSeconds * 1000,
      challengedBy: [],
      resolved: false,
    };
    pushEvent(events, "uno_window_open", `${actor.name} 只剩 1 张牌，请拍下 UNO！`, actor.id, now);
  } else if (actor.hand.length === 0) {
    finishGame(next, actor.id, now, events);
    return { room: next, events };
  } else {
    next.unoWindow = null;
  }

  if (card.color === "wild") {
    next.pendingColor = chosenColor!;
  } else {
    next.pendingColor = null;
  }

  let skipCount = 0;
  const nextPlayer = next.players[nextSeat(next, next.currentTurnIndex, next.direction)];
  const nextPlayerId = nextPlayer?.id;
  if (card.value === "reverse") {
    if (next.players.length === 2) {
      skipCount = 1;
    } else {
      next.direction = next.direction === 1 ? -1 : 1;
      pushEvent(events, "reverse", "方向反转！", undefined, now, { direction: next.direction });
    }
  } else if (card.value === "skip") {
    skipCount = 1;
    pushEvent(events, "skip", "跳过下一位！", undefined, now, { targetId: nextPlayerId });
  } else if (card.value === "draw2" || card.value === "wild4") {
    const penalty = card.value === "draw2" ? 2 : 4;
    const victim = next.players[nextSeat(next, next.currentTurnIndex, next.direction)];
    if (victim) {
      const drawn = drawCards(next, victim, penalty, rng);
      victim.restrictedTurns = Math.max(victim.restrictedTurns, 1);
      victim.unoCalledAt = null;
      pushEvent(events, "penalty_draw", `${victim.name} 被加牌 ${drawn} 张，下次出牌限时 ${config.restrictedTurnSeconds} 秒`, victim.id, now, { targetId: victim.id, amount: drawn });
      if (next.unoWindow?.playerId === victim.id) next.unoWindow.resolved = true;
    }
    skipCount = 1;
  } else if (card.value === "roulette") {
    // 下一位玩家被送上命运转盘：回合移交给 TA，但需先完成转盘才能出牌或摸牌
    if (nextPlayer) {
      next.roulette = {
        playerId: nextPlayer.id,
        openedAt: now,
        readyDeadlineMs: now + ROULETTE_READY_MS,
        result: null,
        startedAt: null,
        resolveAt: null,
        settled: false,
        settledAt: null,
      };
      pushEvent(events, "roulette_open", `${actor.name} 打出了俄罗斯转盘！${nextPlayer.name} 被送上转盘`, nextPlayer.id, now, { targetId: nextPlayer.id, card: { ...card } });
    }
  }

  advanceTurn(next, config, now, skipCount, events);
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
  if (next.status !== "playing" || next.phase !== "awaiting_play") {
    return { room: timed.room, events, error: "当前不在出牌阶段" };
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
  advanceTurn(next, config, now, 0, events);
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
  if (next.status !== "playing" || next.phase !== "awaiting_play") {
    return { room: timed.room, events, error: "当前不在出牌阶段" };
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

/** 等待开局阶段：非房主玩家切换准备状态（房主无需准备） */
export function setReady(
  room: Room,
  playerId: string,
  ready: boolean,
  now: number,
): { room: Room; events: GameEvent[]; error?: string } {
  if (room.status !== "waiting") {
    return { room, events: [], error: "牌局已开始，无法修改准备状态" };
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
    turnDurationSec: room.turnDurationSec,
    topCard: topCard(room),
    discardCount: room.discard.length,
    pendingColor: room.pendingColor,
    direction: room.direction,
    unoWindow: room.unoWindow,
    roulette: room.roulette ? { ...room.roulette } : null,
    chat: room.chat.slice(-100),
    recentEvents: (room.recentEvents ?? []).slice(-40),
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
