import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "@/lib/config";
import { callUno, challengeUno, playCard } from "@/lib/engine";
import { makeCard, makePlayer, makeRoom } from "./helpers";

const NOW = 1_000_000;

function roomWithOneCardLeft() {
  const room = makeRoom();
  room.players[0].hand = [makeCard("blue", "1", "last1"), makeCard("red", "5", "play")];
  const res = playCard(room, DEFAULT_CONFIG, "p1", "play", undefined, NOW);
  return res.room;
}

describe("UNO 审判", () => {
  it("出到只剩 1 张牌时自动开启审判窗口", () => {
    const room = roomWithOneCardLeft();
    expect(room.players[0].hand).toHaveLength(1);
    expect(room.unoWindow).not.toBeNull();
    expect(room.unoWindow?.playerId).toBe("p1");
    expect(room.unoWindow?.deadlineMs).toBe(NOW + DEFAULT_CONFIG.unoWindowSeconds * 1000);
  });

  it("窗口内拍下 UNO 后，审判者被罚摸 2 张并受限", () => {
    const room = roomWithOneCardLeft();
    const called = callUno(room, DEFAULT_CONFIG, "p1", NOW + 500);
    expect(called.error).toBeUndefined();
    expect(called.room.players[0].unoCalledAt).toBe(NOW + 500);

    const judged = challengeUno(called.room, DEFAULT_CONFIG, "p2", "p1", NOW + 1000, () => 0.5);
    expect(judged.error).toBeUndefined();
    expect(judged.room.players[1].hand.length).toBe(3); // 1 + 2
    expect(judged.room.players[1].restrictedTurns).toBe(1);
    expect(judged.room.players[0].hand).toHaveLength(1);
    expect(judged.room.unoWindow?.resolved).toBe(true);
  });

  it("未拍 UNO 被审判时，出牌者被罚摸 2 张并受限", () => {
    const room = roomWithOneCardLeft();
    const judged = challengeUno(room, DEFAULT_CONFIG, "p2", "p1", NOW + 1000, () => 0.5);
    expect(judged.error).toBeUndefined();
    expect(judged.room.players[0].hand.length).toBe(3);
    expect(judged.room.players[0].restrictedTurns).toBe(1);
    expect(judged.room.players[1].hand.length).toBe(1);
  });

  it("同一 UNO 窗口每人最多审判一次，且不能审判自己", () => {
    const room = roomWithOneCardLeft();
    expect(challengeUno(room, DEFAULT_CONFIG, "p1", "p1", NOW + 100).error).toContain("不能审判自己");
    const first = challengeUno(room, DEFAULT_CONFIG, "p2", "p1", NOW + 100, () => 0.5);
    expect(first.error).toBeUndefined();
    // 窗口已结算，任何再次审判都应拒绝
    expect(challengeUno(first.room, DEFAULT_CONFIG, "p3", "p1", NOW + 200).error).toContain("窗口已关闭");
  });

  it("窗口过期后不能拍 UNO 也不能审判", () => {
    const room = roomWithOneCardLeft();
    const later = NOW + DEFAULT_CONFIG.unoWindowSeconds * 1000 + 1;
    expect(callUno(room, DEFAULT_CONFIG, "p1", later).error).toContain("没有可拍 UNO");
    expect(challengeUno(room, DEFAULT_CONFIG, "p2", "p1", later).error).toContain("窗口已关闭");
  });

  it("只有剩 1 张牌时才能拍 UNO", () => {
    const room = makeRoom();
    expect(callUno(room, DEFAULT_CONFIG, "p1", NOW).error).toContain("没有可拍 UNO");
  });
});
