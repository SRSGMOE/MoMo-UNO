import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "@/lib/config";
import {
  EFFECT_SHOWCASE_MS, applyTimeout, buildRoomSnapshot, dismissRoulette, drawCard, playCard, spinRoulette,
} from "@/lib/engine";
import { ROULETTE_READY_MS, ROULETTE_SPIN_MS, rollRoulette, rouletteOutcomeLabel, roulettePenalty } from "@/lib/roulette";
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

/** 让 p1 打出红色转盘牌，返回开启转盘后的房间（p2 被选中） */
function openRoulette() {
  const room = makeRoom();
  room.players[0].hand = [makeCard("red", "roulette", "rl"), makeCard("blue", "1", "b1")];
  room.players[1].hand = [makeCard("red", "2", "p2c"), makeCard("blue", "7", "p2d")];
  const res = playCard(room, DEFAULT_CONFIG, "p1", "rl", undefined, NOW);
  expect(res.error).toBeUndefined();
  return res;
}

describe("俄罗斯转盘", () => {
  it("6 种结果等概率映射：safe / +1 / +2 / +3 / +4 / +5", () => {
    const samples = [0, 0.166, 0.2, 0.34, 0.5, 0.67, 0.84, 0.999, 1];
    expect(samples.map((v) => rollRoulette(() => v))).toEqual(["safe", "safe", 1, 2, 3, 4, 5, 5, 5]);
    expect(rouletteOutcomeLabel("safe")).toBe("安全");
    expect(rouletteOutcomeLabel(4)).toBe("+4");
    expect(roulettePenalty("safe")).toBe(0);
    expect(roulettePenalty(5)).toBe(5);
  });

  it("打出转盘牌后，下一位玩家开启转盘并接管回合，倒计时变为等待点击截止时间", () => {
    const res = openRoulette();
    expect(res.room.currentTurnIndex).toBe(1);
    expect(res.room.roulette).toMatchObject({
      playerId: "p2",
      result: null,
      startedAt: null,
      resolveAt: null,
      settled: false,
      readyDeadlineMs: NOW + EFFECT_SHOWCASE_MS + ROULETTE_READY_MS,
    });
    expect(res.room.turnDeadlineMs).toBe(NOW + EFFECT_SHOWCASE_MS + ROULETTE_READY_MS);
    expect(res.room.turnStartsAt).toBe(NOW + EFFECT_SHOWCASE_MS);
    expect(res.events.some((e) => e.type === "play" && e.card?.value === "roulette")).toBe(true);
    expect(res.events.find((e) => e.type === "roulette_open")).toMatchObject({ playerId: "p2", targetId: "p2" });
    // 转盘牌按功能牌 20 分计分
    expect(buildRoomSnapshot(res.room, "p1", DEFAULT_CONFIG, []).roulette).toMatchObject({ playerId: "p2", settled: false });
  });

  it("转盘未完成前，被选中的玩家不能出牌或摸牌，也不会被判定为出牌超时", () => {
    const { room } = openRoulette();
    // 功能牌展示 5 秒期间所有人都不能操作；展示结束后、转盘仍待转动时也不能出牌或摸牌
    expect(playCard(room, DEFAULT_CONFIG, "p2", "p2c", undefined, NOW + 1000).error).toBeTruthy();
    const afterLock = NOW + EFFECT_SHOWCASE_MS + 10;
    const blockedPlay = playCard(room, DEFAULT_CONFIG, "p2", "p2c", undefined, afterLock);
    expect(blockedPlay.error).toContain("命运转盘");
    const blockedDraw = drawCard(room, DEFAULT_CONFIG, "p2", afterLock);
    expect(blockedDraw.error).toContain("命运转盘");

    const waiting = applyTimeout(room, DEFAULT_CONFIG, NOW + EFFECT_SHOWCASE_MS + ROULETTE_READY_MS - 1, () => 0.5);
    expect(waiting.room.roulette?.result).toBeNull();
    expect(waiting.room.players[1].hand).toHaveLength(2);
    expect(waiting.events.some((e) => e.type === "timeout")).toBe(false);
  });

  it("只有被转盘选中的玩家能点击开始；开始后 3 秒内不结算，到点按结果罚摸并恢复完整出牌时间", () => {
    const { room } = openRoulette();
    const T = NOW + EFFECT_SHOWCASE_MS;
    expect(spinRoulette(room, DEFAULT_CONFIG, "p2", NOW + 1000, () => 0.5).error).toBeTruthy();
    const wrong = spinRoulette(room, DEFAULT_CONFIG, "p1", T, () => 0.5);
    expect(wrong.error).toContain("只有被转盘选中的玩家");

    const started = spinRoulette(room, DEFAULT_CONFIG, "p2", T, () => 0.5);
    expect(started.error).toBeUndefined();
    expect(started.room.roulette).toMatchObject({
      result: 3, startedAt: T, resolveAt: T + ROULETTE_SPIN_MS, settled: false,
    });
    expect(started.room.turnDeadlineMs).toBeNull();
    expect(started.events.some((e) => e.type === "roulette_spin" && e.playerId === "p2")).toBe(true);

    // 转动中不能重复点击
    const again = spinRoulette(started.room, DEFAULT_CONFIG, "p2", T + 500, () => 0.5);
    expect(again.error).toContain("已经在转动中");

    const before = started.room.players[1].hand.length;
    const mid = applyTimeout(started.room, DEFAULT_CONFIG, T + ROULETTE_SPIN_MS - 1, () => 0.5);
    expect(mid.room.roulette?.settled).toBe(false);
    expect(mid.room.players[1].hand).toHaveLength(before);

    const done = applyTimeout(started.room, DEFAULT_CONFIG, T + ROULETTE_SPIN_MS, () => 0.5);
    expect(done.room.roulette).toMatchObject({ result: 3, settled: true });
    expect(done.room.players[1].hand).toHaveLength(before + 3);
    expect(done.room.turnDeadlineMs).toBe(T + ROULETTE_SPIN_MS + DEFAULT_CONFIG.normalTurnSeconds * 1000);
    expect(done.room.turnDurationSec).toBe(DEFAULT_CONFIG.normalTurnSeconds);
    expect(done.events.find((e) => e.type === "roulette_result")).toMatchObject({
      playerId: "p2", outcome: 3, amount: 3,
    });
  });

  it("抽中安全不摸牌；结算后玩家可正常出牌并清除转盘记录，也可主动关闭结果", () => {
    const { room } = openRoulette();
    const T = NOW + EFFECT_SHOWCASE_MS;
    const started = spinRoulette(room, DEFAULT_CONFIG, "p2", T, () => 0.01);
    expect(started.room.roulette?.result).toBe("safe");
    const done = applyTimeout(started.room, DEFAULT_CONFIG, T + ROULETTE_SPIN_MS, () => 0.01);
    expect(done.room.roulette?.settled).toBe(true);
    expect(done.room.players[1].hand).toHaveLength(2);
    expect(done.events.find((e) => e.type === "roulette_result")).toMatchObject({ outcome: "safe", amount: 0 });

    const play = playCard(done.room, DEFAULT_CONFIG, "p2", "p2c", undefined, T + ROULETTE_SPIN_MS + 100);
    expect(play.error).toBeUndefined();
    expect(play.room.roulette).toBeNull();

    const notOwner = dismissRoulette(done.room, "p1", T + ROULETTE_SPIN_MS + 100);
    expect(notOwner.error).toBeTruthy();
    const dismissed = dismissRoulette(done.room, "p2", T + ROULETTE_SPIN_MS + 100);
    expect(dismissed.room.roulette).toBeNull();
    expect(dismissed.room.version).toBe(done.room.version + 1);
  });

  it("等待点击超时后服务端自动开转，再转 3 秒后结算", () => {
    const { room } = openRoulette();
    const before = room.players[1].hand.length;
    const readyAt = NOW + EFFECT_SHOWCASE_MS + ROULETTE_READY_MS;
    const auto = applyTimeout(room, DEFAULT_CONFIG, readyAt, () => 0.99);
    expect(auto.room.roulette).toMatchObject({
      result: 5, auto: true, startedAt: readyAt, settled: false,
    });
    expect(auto.room.turnDeadlineMs).toBeNull();
    expect(auto.events.some((e) => e.type === "roulette_spin" && e.message.includes("自动开转"))).toBe(true);
    // 自动开转后不能再次点击
    const late = spinRoulette(auto.room, DEFAULT_CONFIG, "p2", readyAt + 100, () => 0.5);
    expect(late.error).toContain("已经在转动中");

    const done = applyTimeout(
      auto.room, DEFAULT_CONFIG, readyAt + ROULETTE_SPIN_MS, () => 0.99,
    );
    expect(done.room.roulette?.settled).toBe(true);
    expect(done.room.players[1].hand).toHaveLength(before + 5);
  });

  it("转盘牌作为最后一张牌打出时直接获胜，不触发转盘", () => {
    const room = makeRoom();
    room.players[0].hand = [makeCard("red", "roulette", "last")];
    const res = playCard(room, DEFAULT_CONFIG, "p1", "last", undefined, NOW);
    expect(res.room.status).toBe("finished");
    expect(res.room.roulette).toBeNull();
    expect(res.room.players[1].hand).toHaveLength(1);
  });

  it("服务端动作流：出转盘牌 → 被选中玩家开始转动 → 3 秒后快照结算 → 确认关闭", async () => {
    const created = await svc.createRoom({ type: "normal", clientId: "p_000001", name: "房主" });
    const code = created.code;
    await svc.joinRoom(code, null, "p_000002", "玩家2");
    await svc.dispatchAction(code, "p_000002", { type: "set_ready", ready: true });
    await svc.dispatchAction(code, "p_000001", { type: "start_game" });

    const stored = (await store.getRoom(code))!;
    stored.discard[stored.discard.length - 1] = makeCard("red", "5", "svc-top");
    // 开局座位随机：把回合固定到 p_000001（2 人局下一位必然是其对手 p_000002）
    const p1Idx = stored.players.findIndex((p) => p.id === "p_000001");
    stored.currentTurnIndex = p1Idx;
    stored.players[p1Idx].hand = [makeCard("red", "roulette", "svc-rl"), makeCard("blue", "1", "svc-b1")];
    await store.saveRoom(stored);

    const played = await svc.dispatchAction(code, "p_000001", { type: "play_card", cardId: "svc-rl" });
    expect(played.ok).toBe(true);
    // 跳过功能牌 5 秒展示锁（测试中直接把演示锁截止时间拨到过去）
    const afterPlay = (await store.getRoom(code))!;
    afterPlay.turnStartsAt = Date.now() - 1;
    if (afterPlay.roulette) afterPlay.roulette.readyDeadlineMs = Date.now() + ROULETTE_READY_MS;
    await store.saveRoom(afterPlay);

    const p2Snapshot = await svc.getSnapshot(code, "p_000002");
    expect(p2Snapshot.roulette).toMatchObject({ playerId: "p_000002", result: null, settled: false });

    // 非被选中玩家不能转动
    await expect(svc.dispatchAction(code, "p_000001", { type: "spin_roulette" })).rejects.toThrow("只有被转盘选中的玩家");
    const spun = await svc.dispatchAction(code, "p_000002", { type: "spin_roulette" });
    expect(spun.ok).toBe(true);
    const spinning = await svc.getSnapshot(code, "p_000002");
    expect(spinning.roulette?.result).not.toBeNull();
    expect(spinning.roulette?.settled).toBe(false);

    // 把转动结束时间拨到过去，下一次读取快照时惰性结算
    const live = (await store.getRoom(code))!;
    live.roulette!.startedAt = Date.now() - ROULETTE_SPIN_MS - 10;
    live.roulette!.resolveAt = Date.now() - 10;
    await store.saveRoom(live);

    const settledSnap = await svc.getSnapshot(code, "p_000002");
    expect(settledSnap.roulette?.settled).toBe(true);
    expect(settledSnap.recentEvents.some((e) => e.type === "roulette_result")).toBe(true);

    const dismissed = await svc.dispatchAction(code, "p_000002", { type: "dismiss_roulette" });
    expect(dismissed.ok).toBe(true);
    expect((await svc.getSnapshot(code, "p_000002")).roulette).toBeNull();
  });
});
