import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "@/lib/config";
import { applyTimeout, playCard, startGame } from "@/lib/engine";
import { MemoryStore, setStoreForTest } from "@/lib/store";
import { UnoService } from "@/lib/service";
import { makeCard, makePlayer, makeRoom } from "./helpers";

const NOW = 1_000_000;
let store: MemoryStore;
let svc: UnoService;

beforeEach(() => {
  store = new MemoryStore();
  setStoreForTest(store);
  svc = new UnoService(store);
});

describe("对局记录", () => {
  it("有人出完手牌获胜时写入一条记录，包含名次、累计分与本局分数变化", () => {
    const room = makeRoom({
      players: [makePlayer("p1", "小桃"), makePlayer("p2", "团子")],
    });
    room.players[0].hand = [makeCard("red", "9", "win")];
    room.players[1].hand = [makeCard("red", "8", "a"), makeCard("blue", "7", "b")];
    room.players[1].score = 10;
    const res = playCard(room, DEFAULT_CONFIG, "p1", "win", undefined, NOW + 5000);
    expect(res.error).toBeUndefined();
    expect(res.room.status).toBe("finished");
    const history = res.room.matchHistory ?? [];
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      no: 1,
      reason: "win",
      winnerId: "p1",
      winnerName: "小桃",
      startedAt: NOW,
      endedAt: NOW + 5000,
      durationMs: 5000,
    });
    // 获胜者排第一，带本局分数变化；其他玩家按剩余点数扣分
    expect(history[0].players[0]).toMatchObject({
      id: "p1", name: "小桃", isWinner: true, handCount: 0,
    });
    expect(history[0].players[0].delta).toBeGreaterThan(0);
    expect(history[0].players[1]).toMatchObject({
      id: "p2", name: "团子", isWinner: false, handCount: 2,
    });
    expect(history[0].players[1].delta).toBeLessThan(0);
    expect(history[0].players[1].score).toBe(2);
  });

  it("再来一局后记录按局数递增，保留之前的记录", () => {
    const room = makeRoom({ players: [makePlayer("p1", "小桃"), makePlayer("p2", "团子")] });
    room.players[0].hand = [makeCard("red", "9", "win1")];
    const first = playCard(room, DEFAULT_CONFIG, "p1", "win1", undefined, NOW + 1000).room;
    expect(first.matchHistory).toHaveLength(1);

    // 全员准备后开始第二局（开局会随机座位）
    for (const p of first.players) p.ready = true;
    const started = startGame(first, DEFAULT_CONFIG, NOW + 2000, () => 0.42);
    expect(started.error).toBeUndefined();
    const second = started.room;
    const leader = second.players[second.currentTurnIndex];
    const top = second.discard[second.discard.length - 1];
    expect(top.color).not.toBe("wild");
    leader.hand = [makeCard(top.color, "1", "win2")];
    const done = playCard(second, DEFAULT_CONFIG, leader.id, "win2", undefined, NOW + 3000).room;
    const history = done.matchHistory ?? [];
    expect(history.map((m) => m.no)).toEqual([1, 2]);
    expect(history[0].winnerId).toBe("p1");
    expect(history[1].winnerId).toBe(leader.id);
    expect(history[1].players[0].id).toBe(leader.id);
  });

  it("本桌时长耗尽结束时也记录一局（标记时间到、无胜者）", () => {
    const room = makeRoom({ players: [makePlayer("p1", "小桃"), makePlayer("p2", "团子")] });
    room.tableDurationMs = 1000;
    const res = applyTimeout(room, DEFAULT_CONFIG, NOW + 1500);
    expect(res.room.status).toBe("finished");
    const record = res.room.matchHistory?.[0];
    expect(record).toMatchObject({ no: 1, reason: "timeout", winnerId: null, winnerName: null });
    expect(record?.players.every((p) => p.delta === 0 && !p.isWinner)).toBe(true);
  });

  it("快照下发对局记录；房间最后一人离开后房间与记录一并销毁", async () => {
    const created = await svc.createRoom({ type: "normal", clientId: "p_000001", name: "小桃" });
    const code = created.code;
    await svc.joinRoom(code, null, "p_000002", "团子");

    const room = (await store.getRoom(code))!;
    room.status = "playing";
    room.phase = "awaiting_play";
    room.tableStartedAt = Date.now() - 4000;
    room.tableDurationMs = 60_000;
    room.turnStartsAt = 0;
    room.turnDeadlineMs = Date.now() + 60_000;
    room.discard = [makeCard("red", "5", "top")];
    room.players[0].hand = [makeCard("red", "9", "win")];
    room.players[1].hand = [makeCard("blue", "3", "left")];
    await store.saveRoom(room);

    const play = await svc.dispatchAction(code, "p_000001", { type: "play_card", cardId: "win" });
    expect(play.ok).toBe(true);

    const snap = await svc.getSnapshot(code, "p_000002");
    expect(snap.matchHistory).toHaveLength(1);
    expect(snap.matchHistory[0]).toMatchObject({ no: 1, reason: "win", winnerId: "p_000001" });

    await svc.leaveRoom(code, "p_000001");
    // 还有人在房间内时房间与记录仍然保留
    expect(await store.getRoom(code)).toBeTruthy();
    await svc.leaveRoom(code, "p_000002");
    expect(await store.getRoom(code)).toBeNull();
    await expect(svc.getSnapshot(code, "p_000002")).rejects.toMatchObject({ code: "ROOM_NOT_FOUND" });
  });
});
