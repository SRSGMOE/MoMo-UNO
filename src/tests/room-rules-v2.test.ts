import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "@/lib/config";
import {
  EFFECT_SHOWCASE_MS, TURN_BUFFER_MS, UNO_WINDOW_MAX_MS, applyTimeout, callUno, challengeUno,
  drawCard, playCard, requestPause, setReady, startGame, votePause,
} from "@/lib/engine";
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

describe("UNO 3 秒窗口与下家审判", () => {
  function unoScene() {
    const room = makeRoom({ players: ["p1", "p2", "p3"].map((id) => makePlayer(id, id)) });
    room.players[0].hand = [makeCard("blue", "1", "last"), makeCard("red", "5", "play")];
    room.players[1].hand = [makeCard("red", "6", "p2a"), makeCard("blue", "2", "p2b")];
    room.players[2].hand = [makeCard("red", "7", "p3a"), makeCard("blue", "3", "p3b")];
    return playCard(room, DEFAULT_CONFIG, "p1", "play", undefined, NOW).room;
  }

  it("出到剩 1 张开启固定 3 秒窗口：即使立刻拍下 UNO 也要等满窗口才轮到下家操作", () => {
    const room = unoScene();
    expect(room.phase).toBe("uno_window");
    expect(room.unoWindow).toMatchObject({ playerId: "p1", judgeId: "p2", resolved: false });
    expect(room.unoWindow?.deadlineMs).toBe(NOW + UNO_WINDOW_MAX_MS);
    expect(room.turnStartsAt).toBe(NOW + UNO_WINDOW_MAX_MS);

    const called = callUno(room, DEFAULT_CONFIG, "p1", NOW + 200);
    expect(called.error).toBeUndefined();
    // 立刻拍下也不能提前行动，必须等满 3 秒窗口
    expect(playCard(called.room, DEFAULT_CONFIG, "p2", "p2a", undefined, NOW + 1000).error).toBeTruthy();
    expect(playCard(called.room, DEFAULT_CONFIG, "p2", "p2a", undefined, NOW + 2999).error).toBeTruthy();
    const ready = applyTimeout(called.room, DEFAULT_CONFIG, NOW + 3000);
    expect(ready.room.phase).toBe("awaiting_play");
    expect(ready.room.currentTurnIndex).toBe(1);
    // 窗口结束后下家获得完整出牌时间，可以立刻出牌
    expect(ready.room.turnDeadlineMs).toBe(NOW + 3000 + DEFAULT_CONFIG.normalTurnSeconds * 1000);
    expect(playCard(ready.room, DEFAULT_CONFIG, "p2", "p2a", undefined, NOW + 3000).error).toBeUndefined();
  });

  it("只有下家可以审判，其他玩家不能审判", () => {
    const room = unoScene();
    expect(challengeUno(room, DEFAULT_CONFIG, "p3", "p1", NOW + 100, () => 0.5).error).toContain("只有下家可以审判");
    const judged = challengeUno(room, DEFAULT_CONFIG, "p2", "p1", NOW + 100, () => 0.5);
    expect(judged.error).toBeUndefined();
    expect(judged.room.players[0].hand).toHaveLength(3); // 未拍 UNO：被罚摸 2 张
    // 审判结算后仍需等 3 秒窗口结束，下家才能行动
    expect(playCard(judged.room, DEFAULT_CONFIG, "p2", "p2a", undefined, NOW + 2500).error).toBeTruthy();
    expect(applyTimeout(judged.room, DEFAULT_CONFIG, NOW + 3000).room.phase).toBe("awaiting_play");
  });

  it("窗口内没拍下就等于没喊 UNO；窗口关闭后不能补拍或补审", () => {
    const room = unoScene();
    const closed = applyTimeout(room, DEFAULT_CONFIG, NOW + 3000);
    expect(closed.room.unoWindow?.resolved).toBe(true);
    expect(callUno(closed.room, DEFAULT_CONFIG, "p1", NOW + 3001).error).toBeTruthy();
    expect(challengeUno(closed.room, DEFAULT_CONFIG, "p2", "p1", NOW + 3001, () => 0.5).error).toBeTruthy();
  });
});

describe("回合缓冲与功能牌展示锁", () => {
  it("普通出牌后 1 秒缓冲期内下家不能行动，倒计时从缓冲结束后才开始", () => {
    const room = makeRoom({ players: ["p1", "p2", "p3"].map((id) => makePlayer(id, id)) });
    room.players[0].hand = [makeCard("red", "6", "play"), makeCard("blue", "1", "x1"), makeCard("blue", "2", "x2")];
    room.players[1].hand = [makeCard("red", "7", "p2a"), makeCard("blue", "3", "p2b")];
    const next = playCard(room, DEFAULT_CONFIG, "p1", "play", undefined, NOW).room;
    expect(next.currentTurnIndex).toBe(1);
    expect(next.turnStartsAt).toBe(NOW + TURN_BUFFER_MS);
    expect(next.turnDeadlineMs).toBe(NOW + TURN_BUFFER_MS + DEFAULT_CONFIG.normalTurnSeconds * 1000);
    expect(playCard(next, DEFAULT_CONFIG, "p2", "p2a", undefined, NOW + 500).error).toContain("结算中");
    expect(playCard(next, DEFAULT_CONFIG, "p2", "p2a", undefined, NOW + TURN_BUFFER_MS).error).toBeUndefined();
  });

  it("摸牌结束回合同样有 1 秒缓冲", () => {
    const room = makeRoom({ players: ["p1", "p2", "p3"].map((id) => makePlayer(id, id)) });
    const next = drawCard(room, DEFAULT_CONFIG, "p1", NOW).room;
    expect(next.currentTurnIndex).toBe(1);
    expect(next.turnStartsAt).toBe(NOW + TURN_BUFFER_MS);
    expect(next.turnDeadlineMs).toBe(NOW + TURN_BUFFER_MS + DEFAULT_CONFIG.normalTurnSeconds * 1000);
    expect(drawCard(next, DEFAULT_CONFIG, "p2", NOW + 500).error).toContain("结算中");
  });

  it("被使用功能牌的玩家展示 5 秒（3+2）期间所有玩家不可操作", () => {
    const room = makeRoom({ players: ["p1", "p2", "p3", "p4"].map((id) => makePlayer(id, id)) });
    room.players[0].hand = [makeCard("red", "skip", "sk"), makeCard("blue", "1", "x1"), makeCard("blue", "2", "x2")];
    room.players[2].hand = [makeCard("red", "7", "p3a"), makeCard("blue", "3", "p3b")];
    const next = playCard(room, DEFAULT_CONFIG, "p1", "sk", undefined, NOW).room;
    expect(next.currentTurnIndex).toBe(2); // 4 人局跳过下一位
    expect(next.turnStartsAt).toBe(NOW + EFFECT_SHOWCASE_MS);
    expect(next.turnDeadlineMs).toBe(NOW + EFFECT_SHOWCASE_MS + DEFAULT_CONFIG.normalTurnSeconds * 1000);
    expect(playCard(next, DEFAULT_CONFIG, "p3", "p3a", undefined, NOW + EFFECT_SHOWCASE_MS - 1).error).toBeTruthy();
    expect(playCard(next, DEFAULT_CONFIG, "p3", "p3a", undefined, NOW + EFFECT_SHOWCASE_MS).error).toBeUndefined();
  });

  it("2 人局打出跳过 / +2 等不会让出牌者连续行动，而是轮到对手", () => {
    const room = makeRoom({ players: [makePlayer("p1"), makePlayer("p2")] });
    room.players[0].hand = [makeCard("red", "skip", "sk"), makeCard("blue", "1", "x1"), makeCard("blue", "2", "x2")];
    room.players[1].hand = [makeCard("red", "7", "p2a"), makeCard("blue", "3", "p2b")];
    const skipped = playCard(room, DEFAULT_CONFIG, "p1", "sk", undefined, NOW).room;
    // 对手回合：跳过牌只结束出牌者回合，不会跳回给自己
    expect(skipped.currentTurnIndex).toBe(1);
    expect(playCard(skipped, DEFAULT_CONFIG, "p1", "x1", undefined, NOW + EFFECT_SHOWCASE_MS).error).toBeTruthy();
    expect(playCard(skipped, DEFAULT_CONFIG, "p2", "p2a", undefined, NOW + EFFECT_SHOWCASE_MS).error).toBeUndefined();

    const room2 = makeRoom({ players: [makePlayer("p1"), makePlayer("p2")] });
    room2.players[0].hand = [makeCard("red", "draw2", "d2"), makeCard("blue", "1", "x1"), makeCard("blue", "2", "x2")];
    room2.players[1].hand = [makeCard("red", "7", "p2a"), makeCard("blue", "3", "p2b")];
    const drawn = playCard(room2, DEFAULT_CONFIG, "p1", "d2", undefined, NOW).room;
    expect(drawn.players[1].hand).toHaveLength(4);
    expect(drawn.players[1].restrictedTurns).toBe(1);
    expect(drawn.currentTurnIndex).toBe(1);
    expect(playCard(drawn, DEFAULT_CONFIG, "p2", "p2a", undefined, NOW + EFFECT_SHOWCASE_MS).error).toBeUndefined();
  });
});

describe("对局结束准备状态 / 再来一局", () => {
  it("获胜后其他玩家默认已准备，可取消准备，全员准备后房主可再来一局", () => {
    const room = makeRoom({ players: ["p1", "p2", "p3"].map((id) => makePlayer(id, id)) });
    room.players[0].hand = [makeCard("red", "5", "win")];
    const finished = playCard(room, DEFAULT_CONFIG, "p1", "win", undefined, NOW).room;
    expect(finished.status).toBe("finished");
    expect(finished.players.find((p) => p.id === "p2")?.ready).toBe(true);
    expect(finished.players.find((p) => p.id === "p3")?.ready).toBe(true);
    expect(finished.players.find((p) => p.id === "p1")?.ready).toBe(false);

    // 结束后允许其他玩家取消准备
    const canceled = setReady(finished, "p2", false, NOW + 100);
    expect(canceled.error).toBeUndefined();
    expect(canceled.room.players.find((p) => p.id === "p2")?.ready).toBe(false);
    expect(startGame(canceled.room, DEFAULT_CONFIG, NOW + 200).error).toContain("未准备");

    const readyAgain = setReady(canceled.room, "p2", true, NOW + 300).room;
    const restarted = startGame(readyAgain, DEFAULT_CONFIG, NOW + 400, () => 0.3);
    expect(restarted.error).toBeUndefined();
    expect(restarted.room.status).toBe("playing");
    expect(restarted.room.players.every((p) => p.ready === false)).toBe(true);
    expect(restarted.room.players.every((p) => p.hand.length === 7)).toBe(true);
  });
});

describe("暂停 / 恢复继续全票表决", () => {
  function playingRoom() {
    return makeRoom({ players: ["p1", "p2", "p3"].map((id) => makePlayer(id, id)) });
  }

  it("暂停需要其他玩家全票同意，暂停期间冻结超时并禁止出牌，恢复后倒计时顺延", () => {
    const room = playingRoom();
    const started = requestPause(room, "p1", "pause", NOW + 1000);
    expect(started.error).toBeUndefined();
    expect(started.room.paused).toBe(false);
    expect(started.room.pauseVote).toMatchObject({ requesterId: "p1", kind: "pause", approvals: [] });
    expect(started.room.pauseUsedIds).toEqual(["p1"]);

    // 发起人不能自己投票；同一玩家不能重复投票
    expect(votePause(started.room, "p1", true, NOW + 1100).error).toBeTruthy();
    const v2 = votePause(started.room, "p2", true, NOW + 1200);
    expect(v2.error).toBeUndefined();
    expect(v2.room.paused).toBe(false);
    expect(votePause(v2.room, "p2", true, NOW + 1250).error).toBeTruthy();
    // 还差 p3 同意
    expect(v2.room.pauseVote?.approvals).toEqual(["p2"]);
    const v3 = votePause(v2.room, "p3", true, NOW + 1500);
    expect(v3.error).toBeUndefined();
    expect(v3.room.paused).toBe(true);
    expect(v3.room.pausedAt).toBe(NOW + 1500);
    expect(v3.room.pauseVote).toBeNull();

    // 暂停期间冻结所有计时：超时不会触发，也不能出牌
    const deadlineBefore = v3.room.turnDeadlineMs!;
    const frozen = applyTimeout(v3.room, DEFAULT_CONFIG, NOW + 60_000_000);
    expect(frozen.room.turnDeadlineMs).toBe(deadlineBefore);
    expect(frozen.events).toHaveLength(0);
    expect(playCard(v3.room, DEFAULT_CONFIG, "p1", "none", undefined, NOW + 2000).error).toContain("暂停");

    // 恢复也需要其他玩家全票同意
    const r1 = requestPause(v3.room, "p2", "resume", NOW + 3000);
    expect(r1.error).toBeUndefined();
    expect(r1.room.pauseVote).toMatchObject({ requesterId: "p2", kind: "resume" });
    const r2 = votePause(r1.room, "p1", true, NOW + 3500);
    expect(r2.room.paused).toBe(true);
    const r3 = votePause(r2.room, "p3", true, NOW + 4000);
    expect(r3.error).toBeUndefined();
    expect(r3.room.paused).toBe(false);
    // 暂停了 4000 - 1500 = 2500ms，倒计时与桌时相应顺延
    expect(r3.room.turnDeadlineMs).toBe(deadlineBefore + 2500);
    expect(r3.room.tableStartedAt).toBe((playingRoom().tableStartedAt ?? 0) + 2500);

    // 每位玩家每局仅能申请暂停 1 次
    expect(requestPause(r3.room, "p1", "pause", NOW + 5000).error).toContain("已经使用过一次");
  });

  it("任一人拒绝则表决失败，不进入暂停；发起人仍消耗本局暂停次数", () => {
    const room = playingRoom();
    const started = requestPause(room, "p1", "pause", NOW + 1000).room;
    const rejected = votePause(started, "p2", false, NOW + 1200);
    expect(rejected.error).toBeUndefined();
    expect(rejected.room.paused).toBe(false);
    expect(rejected.room.pauseVote).toBeNull();
    expect(rejected.room.pauseUsedIds).toEqual(["p1"]);
    expect(requestPause(rejected.room, "p1", "pause", NOW + 2000).error).toContain("已经使用过一次");
    // 其他未使用过的玩家仍可发起
    expect(requestPause(rejected.room, "p2", "pause", NOW + 2100).error).toBeUndefined();
  });
});

describe("游玩期间强制离开房间", () => {
  async function startThreePlayerRoom() {
    const snap = await svc.createRoom({ type: "normal", clientId: "p_000001", name: "房主" });
    await svc.joinRoom(snap.code, null, "p_000002", "玩家2");
    await svc.joinRoom(snap.code, null, "p_000003", "玩家3");
    for (const id of ["p_000002", "p_000003"]) {
      await svc.dispatchAction(snap.code, id, { type: "set_ready", ready: true });
    }
    await svc.dispatchAction(snap.code, "p_000001", { type: "start_game" });
    return snap.code;
  }

  it("离开后清除座位与手牌，其他玩家继续游玩，并产生退出播报事件", async () => {
    const code = await startThreePlayerRoom();
    const stored = (await store.getRoom(code))!;
    // 让玩家2成为当前回合玩家，验证其离开后回合能交给下一位
    stored.currentTurnIndex = stored.players.findIndex((p) => p.id === "p_000002");
    await store.saveRoom(stored);

    await svc.leaveRoom(code, "p_000002");
    const room = (await store.getRoom(code))!;
    expect(room.status).toBe("playing");
    expect(room.phase).not.toBe("finished");
    expect(room.players.map((p) => p.id).sort()).toEqual(["p_000001", "p_000003"]);
    expect(room.players.every((p) => p.hand.length === 7)).toBe(true);
    expect(room.recentEvents?.some((e) => e.type === "player_left" && e.message.includes("玩家2") && e.message.includes("退出"))).toBe(true);
    const snap = await svc.getSnapshot(code, "p_000001");
    expect(snap.currentTurnPlayerId).toBeTruthy();
    expect(snap.players.some((p) => p.id === "p_000002")).toBe(false);
  });

  it("2 人局一人离开后剩余玩家仍可继续游戏，不会直接结束牌局", async () => {
    const snap = await svc.createRoom({ type: "normal", clientId: "p_000001", name: "房主" });
    await svc.joinRoom(snap.code, null, "p_000002", "玩家2");
    await svc.dispatchAction(snap.code, "p_000002", { type: "set_ready", ready: true });
    await svc.dispatchAction(snap.code, "p_000001", { type: "start_game" });
    await svc.leaveRoom(snap.code, "p_000002");
    const room = (await store.getRoom(snap.code))!;
    expect(room.status).toBe("playing");
    expect(room.players.map((p) => p.id)).toEqual(["p_000001"]);
    const view = await svc.getSnapshot(snap.code, "p_000001");
    expect(view.currentTurnPlayerId).toBe("p_000001");
    expect(view.turnDeadlineMs).toBeTruthy();
  });
});
