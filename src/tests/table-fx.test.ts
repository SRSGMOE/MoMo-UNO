import { describe, expect, it } from "vitest";
import type { GameEvent } from "@/lib/types";
import { buildFxBundles, cardShortLabel, isFxEvent, layoutFixedSeats, layoutSeats } from "@/components/room/table-fx";
import { makeCard } from "./helpers";

const T = 1_000_000;

function ev(partial: Partial<GameEvent> & Pick<GameEvent, "type" | "id">): GameEvent {
  return { message: partial.type, createdAt: T, ...partial };
}

describe("事件 → 动画批次", () => {
  it("出牌事件吸收紧随其后的功能牌效果，并跳过夹在中间的 UNO 窗口事件", () => {
    const bundles = buildFxBundles([
      ev({ id: "e1", type: "play", playerId: "p1", card: makeCard("red", "skip", "c1") }),
      ev({ id: "e2", type: "uno_window_open", playerId: "p1" }),
      ev({ id: "e3", type: "skip", targetId: "p2" }),
      ev({ id: "e4", type: "turn", playerId: "p3" }),
      ev({ id: "e5", type: "play", playerId: "p3", card: makeCard("wild", "wild4", "c2"), chosenColor: "blue" }),
      ev({ id: "e6", type: "penalty_draw", playerId: "p4", targetId: "p4", amount: 4 }),
      ev({ id: "e7", type: "turn", playerId: "p1" }),
    ]);
    expect(bundles).toHaveLength(2);
    expect(bundles[0]).toMatchObject({
      kind: "play", actorId: "p1", effects: ["skip"], targetId: "p2",
      card: { id: "c1", value: "skip" },
    });
    expect(bundles[1]).toMatchObject({
      kind: "play", actorId: "p3", effects: ["penalty_draw"], targetId: "p4", amount: 4, chosenColor: "blue",
    });
  });

  it("反转牌记录新方向；2 人局反转没有 reverse 事件时标记 twoPlayerReverse", () => {
    const four = buildFxBundles([
      ev({ id: "a", type: "play", playerId: "p1", card: makeCard("red", "reverse", "r1") }),
      ev({ id: "b", type: "reverse", direction: -1 }),
      ev({ id: "c", type: "turn", playerId: "p4" }),
    ], { playerCount: 4 });
    expect(four[0]).toMatchObject({ kind: "play", effects: ["reverse"], direction: -1 });

    const two = buildFxBundles([
      ev({ id: "a", type: "play", playerId: "p1", card: makeCard("red", "reverse", "r2") }),
      ev({ id: "b", type: "turn", playerId: "p1" }),
    ], { playerCount: 2 });
    expect(two[0]).toMatchObject({ kind: "play", effects: [], twoPlayerReverse: true });
  });

  it("摸牌、超时、UNO、审判、胜利与开局分别生成独立批次，忽略聊天与回合事件", () => {
    const bundles = buildFxBundles([
      ev({ id: "1", type: "start" }),
      ev({ id: "2", type: "turn", playerId: "p1" }),
      ev({ id: "3", type: "draw", playerId: "p1", amount: 1 }),
      ev({ id: "4", type: "timeout", playerId: "p2", amount: 2 }),
      ev({ id: "5", type: "uno_called", playerId: "p3" }),
      ev({ id: "6", type: "challenge_success", playerId: "p3", amount: 2 }),
      ev({ id: "7", type: "challenge_failed", playerId: "p1", amount: 2 }),
      ev({ id: "8", type: "finish", playerId: "p2", amount: 120 }),
      ev({ id: "9", type: "chat", playerId: "p1" }),
      ev({ id: "10", type: "sticker", playerId: "p2" }),
    ]);
    expect(bundles.map((b) => b.kind)).toEqual(["start", "draw", "draw", "uno", "challenge", "challenge", "finish"]);
    expect(bundles[1]).toMatchObject({ kind: "draw", playerId: "p1", amount: 1, timeout: false });
    expect(bundles[2]).toMatchObject({ kind: "draw", playerId: "p2", amount: 2, timeout: true });
    expect(bundles[3]).toMatchObject({ kind: "uno", playerId: "p3" });
    expect(bundles[4]).toMatchObject({ kind: "challenge", success: true, penalizedId: "p3", amount: 2 });
    expect(bundles[5]).toMatchObject({ kind: "challenge", success: false, penalizedId: "p1", amount: 2 });
    expect(bundles[6]).toMatchObject({ kind: "finish", winnerId: "p2", amount: 120 });
  });

  it("没有 id 的旧事件用类型+时间戳生成稳定回退 id", () => {
    const bundles = buildFxBundles([{ type: "draw", message: "摸牌", playerId: "p1", createdAt: T, amount: 1 }]);
    expect(bundles[0].id).toBe(`draw:${T}:0`);
    expect(isFxEvent({ type: "skip", message: "", createdAt: T })).toBe(true);
    expect(isFxEvent({ type: "turn", message: "", createdAt: T })).toBe(false);
    expect(isFxEvent({ type: "play", message: "", createdAt: T, card: makeCard("red", "7") })).toBe(true);
  });

  it("按 isFxEvent 过滤后仍能合并功能牌效果（与客户端事件流一致）", () => {
    const events: GameEvent[] = [
      ev({ id: "1", type: "play", playerId: "p1", card: makeCard("red", "skip", "s1") }),
      ev({ id: "2", type: "skip", targetId: "p2" }),
      ev({ id: "3", type: "turn", playerId: "p3" }),
      ev({ id: "4", type: "chat", playerId: "p2" }),
      ev({ id: "5", type: "play", playerId: "p3", card: makeCard("red", "reverse", "r1") }),
      ev({ id: "6", type: "reverse", direction: -1 }),
      ev({ id: "7", type: "turn", playerId: "p2" }),
      ev({ id: "8", type: "play", playerId: "p2", card: makeCard("wild", "wild4", "w1"), chosenColor: "green" }),
      ev({ id: "9", type: "penalty_draw", playerId: "p4", targetId: "p4", amount: 4 }),
      ev({ id: "10", type: "turn", playerId: "p1" }),
    ];
    const bundles = buildFxBundles(events.filter(isFxEvent), { playerCount: 4 });
    expect(bundles).toHaveLength(3);
    expect(bundles[0]).toMatchObject({ kind: "play", effects: ["skip"], targetId: "p2" });
    expect(bundles[1]).toMatchObject({ kind: "play", effects: ["reverse"], direction: -1 });
    expect(bundles[2]).toMatchObject({ kind: "play", effects: ["penalty_draw"], targetId: "p4", amount: 4, chosenColor: "green" });
  });

  it("卡牌简称覆盖数字牌、功能牌与万能牌", () => {
    expect(cardShortLabel(makeCard("red", "7"))).toBe("红 7");
    expect(cardShortLabel(makeCard("blue", "draw2"))).toBe("蓝 +2");
    expect(cardShortLabel(makeCard("green", "skip"))).toBe("绿 跳过");
    expect(cardShortLabel(makeCard("wild", "wild4"))).toBe("万能·+4");
    expect(cardShortLabel(makeCard("red", "roulette"))).toBe("红 转盘");
  });

  it("命运转盘结算事件生成独立动画批次：有罚摸与安全两种", () => {
    const bundles = buildFxBundles([
      ev({ id: "r0", type: "play", playerId: "p1", card: makeCard("red", "roulette", "r0c") }),
      ev({ id: "r1", type: "roulette_open", playerId: "p2", targetId: "p2" }),
      ev({ id: "r2", type: "turn", playerId: "p2" }),
      ev({ id: "r3", type: "roulette_result", playerId: "p2", outcome: 4, amount: 4 }),
      ev({ id: "r4", type: "roulette_result", playerId: "p3", outcome: "safe", amount: 0 }),
    ]);
    expect(bundles.map((b) => b.kind)).toEqual(["play", "roulette_result", "roulette_result"]);
    expect(bundles[1]).toMatchObject({ kind: "roulette_result", playerId: "p2", outcome: 4, amount: 4 });
    expect(bundles[2]).toMatchObject({ kind: "roulette_result", playerId: "p3", outcome: "safe", amount: 0 });
    expect(isFxEvent({ type: "roulette_result", message: "", createdAt: T })).toBe(true);
    expect(isFxEvent({ type: "roulette_open", message: "", createdAt: T })).toBe(false);
  });
});

describe("座位与气泡方位布局", () => {
  it("自己固定在左下角，其余玩家在桌面上半区并保持间距", () => {
    for (const n of [2, 3, 4, 5, 6, 7, 8]) {
      const ids = Array.from({ length: n }, (_, i) => `p${i}`);
      const seats = layoutSeats(ids, "p0");
      expect(seats).toHaveLength(n);
      expect(seats[0]).toMatchObject({ playerId: "p0", x: 14, y: 79, isMe: true, bubbleSide: "above" });
      expect(new Set(seats.map((s) => s.playerId)).size).toBe(n);
      const others = seats.slice(1);
      // 对手全部落在上半区，底部中央与右下留给出牌按钮、手牌区、表情/发言
      expect(others.every((s) => s.y < 50 && s.x >= 8 && s.x <= 94)).toBe(true);
      // 气泡朝桌内侧：左半场在头像右侧，右半场在头像左侧
      expect(others.every((s) => s.bubbleSide === (s.x < 60 ? "right" : "left"))).toBe(true);
      // 任意两位对手头像中心距离不小于 12%（百分位坐标），避免 8 人桌重叠
      for (let i = 0; i < others.length; i++) {
        for (let j = i + 1; j < others.length; j++) {
          const dist = Math.hypot(others[i].x - others[j].x, others[i].y - others[j].y);
          expect(dist).toBeGreaterThan(12);
        }
      }
    }
  });

  it("4 人桌按草稿图排布：左上、正上、右中", () => {
    const seats = layoutSeats(["me", "b", "c", "d"], "me");
    expect(seats[1]).toMatchObject({ playerId: "b", x: 18.9, y: 26.1, bubbleSide: "right" });
    expect(seats[2]).toMatchObject({ playerId: "c", x: 50, y: 12, bubbleSide: "right" });
    expect(seats[3]).toMatchObject({ playerId: "d", x: 87.6, y: 40.4, bubbleSide: "left" });
  });

  it("以我的座位为起点重排顺序，2 人桌对手在正上方，3 人桌左右对称", () => {
    const seats = layoutSeats(["a", "b", "c"], "b");
    expect(seats[0]).toMatchObject({ playerId: "b", isMe: true });
    expect(seats[1].playerId).toBe("c");
    expect(seats[2].playerId).toBe("a");
    expect(seats[1].x).toBeCloseTo(21.8, 1);
    expect(seats[2].x).toBeCloseTo(78.2, 1);
    expect(seats[1].bubbleSide).toBe("right");
    expect(seats[2].bubbleSide).toBe("left");
    const two = layoutSeats(["a", "b"], "a");
    expect(two[1]).toMatchObject({ playerId: "b", x: 50, y: 12, bubbleSide: "right" });
  });

  it("固定四人桌：无论 2/3/4 人都保留 4 个固定槽位，空位留白且已有玩家位置不变", () => {
    const four = layoutFixedSeats(["a", "b", "c", "d"], "a");
    expect(four).toHaveLength(4);
    expect(four.map((s) => s.playerId)).toEqual(["a", "b", "c", "d"]);
    expect(four[0]).toMatchObject({ playerId: "a", x: 14, y: 79, isMe: true, bubbleSide: "above" });
    expect(four[1]).toMatchObject({ playerId: "b", x: 18.9, y: 26.1, bubbleSide: "right" });
    expect(four[2]).toMatchObject({ playerId: "c", x: 50, y: 12, bubbleSide: "right" });
    expect(four[3]).toMatchObject({ playerId: "d", x: 87.6, y: 40.4, bubbleSide: "left" });

    const two = layoutFixedSeats(["a", "b"], "a");
    expect(two.map((s) => s.playerId)).toEqual(["a", "b", "", ""]);
    expect(two.map((s) => [s.x, s.y])).toEqual(four.map((s) => [s.x, s.y]));

    const three = layoutFixedSeats(["a", "b", "c"], "a");
    expect(three.map((s) => s.playerId)).toEqual(["a", "b", "c", ""]);
    // 新人加入补上第四个空位时，前三位玩家坐标完全不变
    expect(three.slice(0, 3).map((s) => [s.x, s.y])).toEqual(four.slice(0, 3).map((s) => [s.x, s.y]));

    // 以其他玩家视角：自己仍固定在左下，未占用的槽位保留（不压缩重排）
    const fromB = layoutFixedSeats(["a", "b"], "b");
    expect(fromB[0]).toMatchObject({ playerId: "b", isMe: true });
    expect(fromB.map((s) => s.playerId)).toEqual(["b", "", "", "a"]);
    const fromC = layoutFixedSeats(["a", "b", "c"], "c");
    expect(fromC[0]).toMatchObject({ playerId: "c", isMe: true });
    expect(fromC.map((s) => s.playerId)).toEqual(["c", "", "a", "b"]);
  });
});
