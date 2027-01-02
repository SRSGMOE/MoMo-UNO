import type { Card, CardColor, GameEvent } from "@/lib/types";
import { normalizeRouletteOutcome, type RouletteOutcome } from "@/lib/roulette";

/** 出牌飞行动画时长（与 globals.css 中的 --fx-fly 保持一致） */
export const FX_FLY_MS = 460;
/** 每个动画批次之间的最小间隔 */
export const FX_BEAT_MS = 680;
/** 功能牌命中玩家后的展示 3 秒 + 淡出 2 秒总时长（与服务端 EFFECT_SHOWCASE_MS 一致） */
export const FX_SHOWCASE_MS = 5000;

const COLOR_TEXT: Record<CardColor, string> = {
  red: "红色",
  yellow: "黄色",
  blue: "蓝色",
  green: "绿色",
  wild: "万能",
};

const COLOR_SHORT: Record<CardColor, string> = {
  red: "红",
  yellow: "黄",
  blue: "蓝",
  green: "绿",
  wild: "万能",
};

const VALUE_TEXT: Record<string, string> = {
  skip: "跳过",
  reverse: "反转",
  draw2: "+2",
  roulette: "转盘",
  wild: "变色",
  wild4: "+4",
};

export function colorText(color: CardColor, short = false): string {
  return short ? COLOR_SHORT[color] : COLOR_TEXT[color];
}

export function cardShortLabel(card: Card): string {
  const value = VALUE_TEXT[card.value] ?? card.value;
  return card.color === "wild" ? `万能·${value}` : `${COLOR_SHORT[card.color]} ${value}`;
}

export function cardFullLabel(card: Card): string {
  const value = VALUE_TEXT[card.value] ?? card.value;
  return card.color === "wild" ? `万能 ${value}` : `${COLOR_TEXT[card.color]} ${value}`;
}

/** 一次出牌批次上叠加的功能牌效果 */
export type PlayEffect = "skip" | "reverse" | "penalty_draw" | "roulette";

export type FxBundle =
  | {
    id: string;
    kind: "play";
    actorId: string;
    card: Card;
    chosenColor?: CardColor;
    message: string;
    effects: PlayEffect[];
    /** 被跳过或被加牌的玩家 */
    targetId?: string;
    /** 加牌张数 */
    amount?: number;
    /** 反转后的方向 */
    direction?: 1 | -1;
    /** 2 人局打出反转牌：没有 reverse 事件，但等价于跳过对手 */
    twoPlayerReverse?: boolean;
  }
  | { id: string; kind: "draw"; playerId: string; amount: number; timeout: boolean; message: string }
  | { id: string; kind: "uno"; playerId: string; message: string }
  | { id: string; kind: "challenge"; success: boolean; penalizedId?: string; amount: number; message: string }
  | { id: string; kind: "roulette_result"; playerId: string; outcome: RouletteOutcome; amount: number; message: string }
  | { id: string; kind: "finish"; winnerId?: string; amount?: number; message: string }
  | { id: string; kind: "start"; message: string };

/**
 * 属于牌桌动画事件流的事件类型。
 * 注意必须包含 skip / reverse / penalty_draw：它们单独不产生动画，
 * 但要保留在过滤后的事件序列里，供 buildFxBundles 合并到前一条出牌事件上。
 */
const FX_EVENT_TYPES = new Set([
  "play", "skip", "reverse", "penalty_draw", "roulette_open",
  "draw", "timeout", "uno_called", "challenge_success", "challenge_failed",
  "roulette_result", "finish", "start",
]);

/**
 * 把服务端事件流转换成有序的动画批次。
 * 出牌事件会吸收紧随其后的 skip / reverse / penalty_draw 事件（中间允许夹着 UNO 窗口开关事件），
 * 这样“打出一张功能牌”只播放一个协调的动画节拍，而不是几个互不相关的特效。
 */
export function buildFxBundles(
  events: GameEvent[],
  ctx: { playerCount?: number } = {},
): FxBundle[] {
  const bundles: FxBundle[] = [];
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    const id = e.id ?? `${e.type}:${e.createdAt}:${i}`;

    if (e.type === "play") {
      if (!e.card || !e.playerId) continue;
      const bundle: Extract<FxBundle, { kind: "play" }> = {
        id,
        kind: "play",
        actorId: e.playerId,
        card: e.card,
        chosenColor: e.chosenColor,
        message: e.message,
        effects: [],
      };
      let j = i + 1;
      for (; j < events.length; j++) {
        const next = events[j];
        if (next.type === "uno_window_open" || next.type === "uno_window_closed") continue;
        if (next.type === "skip") {
          bundle.effects.push("skip");
          if (next.targetId) bundle.targetId = next.targetId;
        } else if (next.type === "reverse") {
          bundle.effects.push("reverse");
          if (next.direction) bundle.direction = next.direction;
        } else if (next.type === "penalty_draw") {
          bundle.effects.push("penalty_draw");
          if (next.targetId) bundle.targetId = next.targetId;
          if (typeof next.amount === "number") bundle.amount = next.amount;
        } else if (next.type === "roulette_open") {
          bundle.effects.push("roulette");
          if (next.targetId) bundle.targetId = next.targetId;
        } else {
          break;
        }
      }
      if (bundle.card.value === "reverse" && ctx.playerCount === 2 && !bundle.effects.includes("reverse")) {
        bundle.twoPlayerReverse = true;
      }
      bundles.push(bundle);
      i = j - 1;
      continue;
    }

    if (e.type === "draw" && e.playerId) {
      bundles.push({ id, kind: "draw", playerId: e.playerId, amount: e.amount ?? 1, timeout: false, message: e.message });
    } else if (e.type === "timeout" && e.playerId) {
      bundles.push({ id, kind: "draw", playerId: e.playerId, amount: e.amount ?? 1, timeout: true, message: e.message });
    } else if (e.type === "uno_called" && e.playerId) {
      bundles.push({ id, kind: "uno", playerId: e.playerId, message: e.message });
    } else if (e.type === "challenge_success") {
      bundles.push({ id, kind: "challenge", success: true, penalizedId: e.playerId, amount: e.amount ?? 0, message: e.message });
    } else if (e.type === "challenge_failed") {
      bundles.push({ id, kind: "challenge", success: false, penalizedId: e.playerId, amount: e.amount ?? 0, message: e.message });
    } else if (e.type === "roulette_result" && e.playerId) {
      const amount = e.amount ?? 0;
      bundles.push({
        id, kind: "roulette_result", playerId: e.playerId,
        outcome: normalizeRouletteOutcome(e.outcome, amount), amount, message: e.message,
      });
    } else if (e.type === "finish") {
      bundles.push({ id, kind: "finish", winnerId: e.playerId, amount: e.amount, message: e.message });
    } else if (e.type === "start") {
      bundles.push({ id, kind: "start", message: e.message });
    }
    // 其它事件（回合切换、聊天、表情等）不产生牌桌动画
  }
  return bundles;
}

/** 该事件是否应进入牌桌动画事件流（客户端先按它过滤，再交给 buildFxBundles 合并） */
export function isFxEvent(event: GameEvent): boolean {
  return FX_EVENT_TYPES.has(event.type);
}

export type BubbleSide = "above" | "left" | "right";

export interface SeatSlot {
  playerId: string;
  /** 相对台面舞台的百分比坐标 */
  x: number;
  y: number;
  isMe: boolean;
  /** 气泡相对头像的方位：自己在上方，左侧半场在右方，右侧半场在左方（同草稿图） */
  bubbleSide: BubbleSide;
  /** 从自己开始沿顺时针的座位序 */
  orderIndex: number;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

const SEAT_CX = 50;
const SEAT_CY = 45;
const SEAT_RX = 38;
const SEAT_RY = 33;
/** 自己固定在左下角，把桌布底部中央让给操作按钮行，右下让给发言 / 表情；整体略向左移 */
const ME_SEAT = { x: 10, y: 79 };

/**
 * 对手席位角度（屏幕坐标系，0° 指向右侧，90° 指向下方）：
 * - 2 人桌：对手正上方；
 * - 3 人桌：左右上方对称；
 * - 4 人桌：按草稿图放在左上、正上、右中；
 * - 5~8 人桌：沿顶部弧线均匀铺开，避开底部操作区。
 */
function opponentAngles(count: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [270];
  if (count === 2) return [222, 318];
  if (count === 3) return [215, 270, 352];
  const start = 205;
  const end = 355;
  const step = (end - start) / (count - 1);
  return Array.from({ length: count }, (_, i) => start + step * i);
}

/**
 * 计算 2~8 人牌桌的座位坐标：
 * 自己在左下角；其余玩家按服务端座位顺序依次排在顶部弧线上，
 * 底部中央与右下留给出牌 / 跳过 / UNO、手牌区和发言 / 表情按钮。
 */
export function layoutSeats(playerIds: string[], myId: string): SeatSlot[] {
  const n = playerIds.length;
  if (n === 0) return [];
  const myIdx = Math.max(0, playerIds.indexOf(myId));
  const ordered: string[] = [];
  for (let k = 0; k < n; k++) ordered.push(playerIds[(myIdx + k) % n]);

  const angles = opponentAngles(n - 1);
  return ordered.map((playerId, orderIndex) => {
    if (orderIndex === 0) {
      return { playerId, x: ME_SEAT.x, y: ME_SEAT.y, isMe: true, bubbleSide: "above" as BubbleSide, orderIndex };
    }
    const rad = (angles[orderIndex - 1] * Math.PI) / 180;
    const x = round1(SEAT_CX + SEAT_RX * Math.cos(rad));
    const y = round1(SEAT_CY + SEAT_RY * Math.sin(rad));
    return {
      playerId,
      x,
      y,
      isMe: false,
      bubbleSide: x < 60 ? "right" as BubbleSide : "left" as BubbleSide,
      orderIndex,
    };
  });
}

/** 固定四人桌的对手槽位角度：左上、正上、右中（与 4 人桌一致） */
const FIXED_FOUR_ANGLES = [215, 270, 352];

/**
 * 固定座位数布局（普通四人桌使用）：始终返回 seatCount 个固定槽位。
 * 无论当前是 2 / 3 / 4 人，槽位坐标都不变；空槽位保留（playerId 为空字符串），
 * 新玩家加入时只填充空位，不会推动已入座玩家的位置。
 */
export function layoutFixedSeats(playerIds: string[], myId: string, seatCount = 4): SeatSlot[] {
  const found = playerIds.indexOf(myId);
  const myIdx = found >= 0 ? found : 0;
  const angles = seatCount === 4 ? FIXED_FOUR_ANGLES : opponentAngles(seatCount - 1);
  const slots: SeatSlot[] = [];
  for (let orderIndex = 0; orderIndex < seatCount; orderIndex++) {
    if (orderIndex === 0) {
      const playerId = playerIds[myIdx] ?? "";
      slots.push({
        playerId,
        x: ME_SEAT.x,
        y: ME_SEAT.y,
        isMe: Boolean(playerId),
        bubbleSide: "above",
        orderIndex,
      });
      continue;
    }
    const rad = (angles[orderIndex - 1] * Math.PI) / 180;
    const x = round1(SEAT_CX + SEAT_RX * Math.cos(rad));
    const y = round1(SEAT_CY + SEAT_RY * Math.sin(rad));
    const seatIdx = (myIdx + orderIndex) % seatCount;
    const playerId = seatIdx < playerIds.length ? playerIds[seatIdx] : "";
    slots.push({
      playerId,
      x,
      y,
      isMe: false,
      bubbleSide: x < 60 ? "right" : "left",
      orderIndex,
    });
  }
  return slots;
}
