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

  it("2 人局反转牌等价于跳过对手", () => {
    const room = makeRoom({ players: [makePlayer("p1"), makePlayer("p2")] });
    room.players[0].hand = [makeCard("red", "reverse", "rev"), makeCard("red", "1")];
    const res = playCard(room, DEFAULT_CONFIG, "p1", "rev", undefined, NOW);
    expect(res.room.currentTurnIndex).toBe(0);
  });

  it("踢出当前回合之前的玩家时不会错位当前回合玩家", () => {
    const room = makeRoom();
    room.currentTurnIndex = 3; // D 的回合
    const res = kickPlayer(room, DEFAULT_CONFIG, "p1", "p2", NOW); // 踢掉 B
    expect(res.error).toBeUndefined();
    expect(res.room.players.map((p) => p.id)).toEqual(["p1", "p3", "p4"]);
    expect(res.room.players[res.room.currentTurnIndex].id).toBe("p4");
  });

  it("踢出当前回合玩家时推进到下一位且不越界", () => {
    const room = makeRoom();
    room.currentTurnIndex = 3;
    const res = kickPlayer(room, DEFAULT_CONFIG, "p1", "p4", NOW);
    expect(res.room.players[res.room.currentTurnIndex].id).toBe("p1");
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
