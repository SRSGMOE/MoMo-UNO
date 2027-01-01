import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "@/lib/config";
import { applyTimeout, buildRoomSnapshot, playCard } from "@/lib/engine";
import { MemoryStore, setStoreForTest } from "@/lib/store";
import { UnoService } from "@/lib/service";
import { makeCard, makeRoom } from "./helpers";

const NOW = 1_000_000;
let store: MemoryStore;
let svc: UnoService;

beforeEach(() => {
  store = new MemoryStore();
  setStoreForTest(store);
  svc = new UnoService(store);
});

describe("牌桌动画事件流", () => {
  it("出牌事件携带卡牌信息，功能牌附带目标、数量或方向", () => {
    const room = makeRoom();
    room.players[0].hand = [makeCard("red", "draw2", "d2"), makeCard("yellow", "skip", "sk"), makeCard("green", "reverse", "rv"), makeCard("wild", "wild", "w")];
    const d2 = playCard(room, DEFAULT_CONFIG, "p1", "d2", undefined, NOW);
    const d2Play = d2.events.find((e) => e.type === "play");
    expect(d2Play?.card).toMatchObject({ id: "d2", color: "red", value: "draw2" });
    const d2Penalty = d2.events.find((e) => e.type === "penalty_draw");
    expect(d2Penalty).toMatchObject({ targetId: "p2", amount: 2 });

    const skipRoom = structuredClone(room);
    skipRoom.players[0].hand.push(makeCard("red", "skip", "sk2"));
    const sk = playCard(skipRoom, DEFAULT_CONFIG, "p1", "sk2", undefined, NOW);
    expect(sk.events.find((e) => e.type === "skip")).toMatchObject({ targetId: "p2" });

    const revRoom = structuredClone(room);
    revRoom.players[0].hand.push(makeCard("red", "reverse", "rv2"));
    const rv = playCard(revRoom, DEFAULT_CONFIG, "p1", "rv2", undefined, NOW);
    expect(rv.events.find((e) => e.type === "reverse")).toMatchObject({ direction: -1 });

    const wildRoom = structuredClone(room);
    wildRoom.players[0].hand.push(makeCard("wild", "wild4", "w4"));
    const w = playCard(wildRoom, DEFAULT_CONFIG, "p1", "w4", "blue", NOW);
    expect(w.events.find((e) => e.type === "play")).toMatchObject({ chosenColor: "blue", card: { value: "wild4" } });
    expect(w.events.find((e) => e.type === "penalty_draw")).toMatchObject({ targetId: "p2", amount: 4 });
  });

  it("超时事件记录罚摸张数", () => {
    const room = makeRoom();
    const res = applyTimeout(room, DEFAULT_CONFIG, NOW + 20_000, () => 0.5);
    const timeout = res.events.find((e) => e.type === "timeout");
    expect(timeout).toMatchObject({ playerId: "p1", amount: 1 });
  });

  it("动作事件带唯一 ID 并持久化到快照 recentEvents", async () => {
    const snap = await svc.createRoom({ type: "normal", clientId: "p_000001", name: "房主" });
    const code = snap.code;
    const host = "p_000001";
    await svc.joinRoom(code, null, "p_000002", "玩家2");
    await svc.dispatchAction(code, "p_000002", { type: "set_ready", ready: true });
    await svc.dispatchAction(code, host, { type: "start_game" });
    const before = await svc.getSnapshot(code, host);
    expect(before.recentEvents.some((e) => e.type === "start")).toBe(true);
    // 开局座位随机，由当前回合玩家执行摸牌
    const firstId = before.currentTurnPlayerId!;
    expect(firstId).toBeTruthy();

    const res = await svc.dispatchAction(code, firstId, { type: "draw_card" });
    expect(res.ok).toBe(true);
    const emitted = res.events ?? [];
    expect(emitted.every((e) => typeof e.id === "string" && e.id.length > 0)).toBe(true);
    const drawEvent = emitted.find((e) => e.type === "draw");
    expect(drawEvent).toMatchObject({ playerId: firstId, amount: 1 });

    const after = await svc.getSnapshot(code, host);
    const ids = after.recentEvents.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(after.recentEvents.some((e) => e.id === drawEvent?.id)).toBe(true);
  });

  it("快照结算超时时把 timeout 事件写入 recentEvents", async () => {
    const snap = await svc.createRoom({ type: "normal", clientId: "p_000001", name: "房主" });
    const code = snap.code;
    await svc.joinRoom(code, null, "p_000002", "玩家2");
    await svc.dispatchAction(code, "p_000002", { type: "set_ready", ready: true });
    await svc.dispatchAction(code, "p_000001", { type: "start_game" });
    const room = await store.getRoom(code);
    expect(room).toBeTruthy();
    const firstId = room!.players[room!.currentTurnIndex].id;
    room!.turnDeadlineMs = Date.now() - 500;
    await store.saveRoom(room!);

    const view = await svc.getSnapshot(code, "p_000001");
    const timeout = view.recentEvents.find((e) => e.type === "timeout");
    expect(timeout).toMatchObject({ playerId: firstId, amount: 1 });
    expect(typeof timeout?.id).toBe("string");
  });

  it("快照最多下发最近 40 条事件", () => {
    const room = makeRoom();
    room.recentEvents = Array.from({ length: 55 }, (_, i) => ({
      id: `e${i}`, type: "play", message: `m${i}`, createdAt: NOW + i,
    }));
    const snapshot = buildRoomSnapshot(room, "p1", DEFAULT_CONFIG, []);
    expect(snapshot.recentEvents).toHaveLength(40);
    expect(snapshot.recentEvents[0].id).toBe("e15");
    expect(snapshot.recentEvents[39].id).toBe("e54");
    expect(snapshot.discardCount).toBe(room.discard.length);
  });

  it("出牌后快照的 discardCount 随弃牌堆递增", () => {
    const room = makeRoom();
    room.players[0].hand = [makeCard("red", "5", "c1"), makeCard("blue", "3", "c2")];
    const played = playCard(room, DEFAULT_CONFIG, "p1", "c1", undefined, NOW);
    expect(played.error).toBeUndefined();
    expect(buildRoomSnapshot(room, "p1", DEFAULT_CONFIG, []).discardCount).toBe(1);
    expect(buildRoomSnapshot(played.room, "p1", DEFAULT_CONFIG, []).discardCount).toBe(2);
  });
});
