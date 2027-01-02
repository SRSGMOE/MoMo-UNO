import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "@/lib/config";
import { canPlay, playCard, startGame, kickPlayer, drawCard } from "@/lib/engine";
import { makeCard, makePlayer, makeRoom } from "./helpers";

const NOW = 1_000_000;

describe("规则引擎", () => {
  it("发牌人数与手牌数符合房间类型", () => {
    const normal = makeRoom({ type: "normal", status: "waiting" });
    const r1 = startGame(normal, DEFAULT_CONFIG, NOW, () => 0.5);
    expect(r1.error).toBeUndefined();
    r1.room.players.forEach((p) => expect(p.hand).toHaveLength(7));

    const partyPlayers = Array.from({ length: 6 }, (_, i) => makePlayer(`p${i}`));
    const party = makeRoom({ type: "party", players: partyPlayers, status: "waiting" });
    const r2 = startGame(party, DEFAULT_CONFIG, NOW, () => 0.5);
    expect(r2.error).toBeUndefined();
    r2.room.players.forEach((p) => expect(p.hand).toHaveLength(5));
  });

  it("每次开启新牌局都会随机重新分配一次座位，seat 序号随新顺序重排", () => {
    const makeWaiting = () => makeRoom({
      type: "normal",
      status: "waiting",
      players: ["p1", "p2", "p3", "p4"].map((id) => makePlayer(id, id)),
    });
    // rng=0 触发最充分的交换，rng 接近 1 保持原顺序：两种随机序列应得到不同座位
    const shuffled = startGame(makeWaiting(), DEFAULT_CONFIG, NOW, () => 0);
    const original = startGame(makeWaiting(), DEFAULT_CONFIG, NOW, () => 0.999);
    expect(shuffled.error).toBeUndefined();
    expect(original.error).toBeUndefined();
    const orderA = shuffled.room.players.map((p) => p.id);
    const orderB = original.room.players.map((p) => p.id);
    expect(orderA.slice().sort()).toEqual(["p1", "p2", "p3", "p4"]);
    expect(orderB).toEqual(["p1", "p2", "p3", "p4"]);
    expect(orderA).not.toEqual(orderB);
    shuffled.room.players.forEach((p, idx) => expect(p.seat).toBe(idx));
    original.room.players.forEach((p, idx) => expect(p.seat).toBe(idx));
    // 先手为洗牌后的第一个座位
    expect(shuffled.room.currentTurnIndex).toBe(0);
    // 每次开局都重新随机：再开一局（同样是新鲜房间）不保证与上一局同序
    const again = startGame(makeWaiting(), DEFAULT_CONFIG, NOW, () => 0);
    expect(again.room.players.map((p) => p.id)).toEqual(orderA);
    const diff = startGame(makeWaiting(), DEFAULT_CONFIG, NOW, () => 0.3);
    expect(diff.room.players.map((p) => p.id)).not.toEqual(orderA);
  });

  it("普通房少于 2 人不能开局；聚会房多于 4 人不能按普通房开局", () => {
    const solo = makeRoom({ players: [makePlayer("p1")], status: "waiting" });
    expect(startGame(solo, DEFAULT_CONFIG, NOW).error).toContain("2~4 人");
    const five = makeRoom({ players: Array.from({ length: 5 }, (_, i) => makePlayer(`p${i}`)), status: "waiting" });
    expect(startGame(five, DEFAULT_CONFIG, NOW).error).toContain("2~4 人");
  });

  it("出牌必须同色或同数字，万能牌任意可出", () => {
    const room = makeRoom();
    expect(canPlay(makeCard("red", "5"), room.discard[0], null)).toBe(true);
    expect(canPlay(makeCard("blue", "5"), room.discard[0], null)).toBe(true);
    expect(canPlay(makeCard("blue", "9"), room.discard[0], null)).toBe(false);
    expect(canPlay(makeCard("wild", "wild4"), room.discard[0], null)).toBe(true);
    expect(canPlay(makeCard("blue", "5"), room.discard[0], "blue")).toBe(true);
  });

  it("万能牌必须指定颜色，否则拒绝", () => {
    const room = makeRoom();
    room.players[0].hand = [makeCard("wild", "wild", "w1"), makeCard("red", "1")];
    const res = playCard(room, DEFAULT_CONFIG, "p1", "w1", undefined, NOW);
    expect(res.error).toContain("必须指定颜色");
    const ok = playCard(room, DEFAULT_CONFIG, "p1", "w1", "green", NOW);
    expect(ok.error).toBeUndefined();
    expect(ok.room.pendingColor).toBe("green");
  });

  it("+2 让下一位摸 2 张并跳过其回合，同时标记受限", () => {
    const room = makeRoom();
    const p1 = room.players[0];
    const p2 = room.players[1];
    p1.hand = [makeCard("red", "draw2", "d2"), makeCard("blue", "1")];
    const before = p2.hand.length;
    const res = playCard(room, DEFAULT_CONFIG, "p1", "d2", undefined, NOW);
    expect(res.error).toBeUndefined();
    expect(res.room.players[1].hand.length).toBe(before + 2);
    expect(res.room.players[1].restrictedTurns).toBe(1);
    expect(res.room.currentTurnIndex).toBe(2);
  });

  it("2 人局反转牌只结束当前回合，轮到对手行动，不会连续出牌", () => {
    const room = makeRoom({ players: [makePlayer("p1"), makePlayer("p2")] });
    room.players[0].hand = [makeCard("red", "reverse", "rev"), makeCard("red", "1"), makeCard("blue", "9", "p1c")];
    room.players[1].hand = [makeCard("red", "5", "p2a"), makeCard("blue", "1", "p2b")];
    const res = playCard(room, DEFAULT_CONFIG, "p1", "rev", undefined, NOW);
    expect(res.error).toBeUndefined();
    // 方向翻转，但轮到对手 p2，而不是回到出牌者 p1
    expect(res.room.currentTurnIndex).toBe(1);
    expect(res.room.direction).toBe(-1);
    // 缓冲期（1 秒）内 p2 还不能行动，缓冲结束后才轮到 p2
    expect(playCard(res.room, DEFAULT_CONFIG, "p2", "p2a", undefined, NOW + 500).error).toBeTruthy();
    expect(playCard(res.room, DEFAULT_CONFIG, "p2", "p2a", undefined, NOW + 1000).error).toBeUndefined();
  });

  it("游戏进行中不能请人出去，返回 GAME_IN_PROGRESS 且房间不变", () => {
    const room = makeRoom(); // 默认 status = playing
    const res = kickPlayer(room, DEFAULT_CONFIG, "p1", "p2", NOW);
    expect(res.error).toContain("游戏进行中");
    expect(res.code).toBe("GAME_IN_PROGRESS");
    expect(res.room.players.map((p) => p.id)).toEqual(["p1", "p2", "p3", "p4"]);
    expect(res.room.kickedIds).toEqual([]);
  });

  it("等待期间房主可以请人出去并加入黑名单", () => {
    const room = makeRoom({ status: "waiting" });
    const res = kickPlayer(room, DEFAULT_CONFIG, "p1", "p2", NOW);
    expect(res.error).toBeUndefined();
    expect(res.room.players.map((p) => p.id)).toEqual(["p1", "p3", "p4"]);
    expect(res.room.kickedIds).toContain("p2");
    expect(res.events.some((e) => e.type === "kick" && e.playerId === "p2")).toBe(true);
  });

  it("摸牌即结束回合", () => {
    const room = makeRoom();
    const res = drawCard(room, DEFAULT_CONFIG, "p1", NOW, () => 0.5);
    expect(res.error).toBeUndefined();
    expect(res.room.players[0].hand.length).toBe(2);
    expect(res.room.currentTurnIndex).toBe(1);
  });

  it("出完最后一张牌即获胜且计分", () => {
    const room = makeRoom();
    room.players[0].hand = [makeCard("red", "5", "last")];
    const res = playCard(room, DEFAULT_CONFIG, "p1", "last", undefined, NOW);
    expect(res.room.status).toBe("finished");
    expect(res.room.players[0].score).toBeGreaterThan(100);
  });
});
