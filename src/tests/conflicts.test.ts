import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "@/lib/config";
import { applyTimeout, callUno, challengeUno, playCard } from "@/lib/engine";
import { MemoryStore, setStoreForTest } from "@/lib/store";
import { UnoService } from "@/lib/service";
import { defaultStickers } from "@/lib/default-data";
import { makeCard, makePlayer, makeRoom } from "./helpers";

const NOW = 1_000_000;
let store: MemoryStore;
let svc: UnoService;

beforeEach(() => {
  store = new MemoryStore();
  setStoreForTest(store);
  svc = new UnoService(store);
});

describe("规则冲突与边界审计", () => {
  it("UNO 窗口过期与出牌超时同时发生时不产生双重惩罚", () => {
    const room = makeRoom();
    room.players[0].hand = [makeCard("blue", "1", "last"), makeCard("red", "5", "play")];
    const afterPlay = playCard(room, DEFAULT_CONFIG, "p1", "play", undefined, NOW).room;
    const later = NOW + 20_000;
    const res = applyTimeout(afterPlay, DEFAULT_CONFIG, later, () => 0.5);
    expect(res.room.unoWindow?.resolved).toBe(true);
    expect(res.room.players[0].hand.length).toBe(1); // 窗口已过期，出牌者不再被重复罚摸
    expect(res.room.players[1].hand.length).toBe(2); // 仅当前回合玩家因超时罚摸 1 张
    expect(res.room.players[1].restrictedTurns).toBe(1);
  });

  it("加牌落在 UNO 窗口玩家身上时会关闭该窗口，避免罚牌后仍可审判", () => {
    const room = makeRoom();
    room.players[1].hand = [makeCard("green", "2", "last2")];
    room.players[0].hand = [makeCard("red", "draw2", "d2"), makeCard("blue", "3", "extra")];
    room.currentTurnIndex = 0;
    room.unoWindow = { playerId: "p2", openedAt: NOW, deadlineMs: NOW + 4000, challengedBy: [], resolved: false };
    const res = playCard(room, DEFAULT_CONFIG, "p1", "d2", undefined, NOW);
    expect(res.room.players[1].hand.length).toBe(3);
    expect(res.events.some((e) => e.type === "uno_window_closed" && e.playerId === "p2")).toBe(true);
    expect(res.room.unoWindow?.playerId).toBe("p1");
  });

  it("同一房间并发动作串行化，版本递增不丢失更新", async () => {
    const snap = await svc.createRoom({ type: "normal", clientId: "p_000001", name: "房主" });
    await svc.joinRoom(snap.code, null, "p_000002", "玩家2");
    const stickers = defaultStickers().slice(0, 10);
    const results = await Promise.all(
      stickers.map((s) => svc.dispatchAction(snap.code, "p_000001", { type: "send_sticker", stickerId: s.id })),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    const view = await svc.getSnapshot(snap.code, "p_000001");
    expect(view.chat.filter((m) => m.kind === "sticker")).toHaveLength(10);
    expect(view.version).toBe(snap.version + 11);
  });

  it("房间密码错误不可加入，正确密码可加入，密码更改后旧密码失效", async () => {
    const snap = await svc.createRoom({ type: "normal", password: "secret", clientId: "p_000001", name: "房主" });
    await expect(svc.joinRoom(snap.code, "wrong", "p_000002", "玩家2")).rejects.toMatchObject({ code: "WRONG_PASSWORD" });
    await expect(svc.joinRoom(snap.code, "secret", "p_000002", "玩家2")).resolves.toBeTruthy();
    await svc.dispatchAction(snap.code, "p_000001", { type: "change_password", password: "newpass" });
    await expect(svc.joinRoom(snap.code, "secret", "p_000003", "玩家3")).rejects.toMatchObject({ code: "WRONG_PASSWORD" });
    await expect(svc.joinRoom(snap.code, "newpass", "p_000003", "玩家3")).resolves.toBeTruthy();
    // 已在房内的玩家重新进入牌桌时不需要再次输入密码
    await expect(svc.joinRoom(snap.code, null, "p_000002", "玩家2")).resolves.toBeTruthy();
  });

  it("请人出去仅限非游戏阶段：游戏中服务端拒绝，等待期可踢且被踢者快照返回 KICKED", async () => {
    const snap = await svc.createRoom({ type: "normal", clientId: "p_000001", name: "房主" });
    await svc.joinRoom(snap.code, null, "p_000002", "玩家2");
    await svc.joinRoom(snap.code, null, "p_000003", "玩家3");
    await svc.dispatchAction(snap.code, "p_000002", { type: "set_ready", ready: true });
    await svc.dispatchAction(snap.code, "p_000003", { type: "set_ready", ready: true });

    await svc.dispatchAction(snap.code, "p_000001", { type: "start_game" });
    await expect(svc.dispatchAction(snap.code, "p_000001", { type: "kick_player", targetId: "p_000002" }))
      .rejects.toMatchObject({ code: "GAME_IN_PROGRESS", status: 409 });
    const duringGame = await svc.getSnapshot(snap.code, "p_000002");
    expect(duringGame.players.some((p) => p.id === "p_000002")).toBe(true);

    const waiting = await svc.createRoom({ type: "normal", clientId: "p_000004", name: "房主2" });
    await svc.joinRoom(waiting.code, null, "p_000005", "玩家5");
    await svc.dispatchAction(waiting.code, "p_000004", { type: "kick_player", targetId: "p_000005" });
    const hostView = await svc.getSnapshot(waiting.code, "p_000004");
    expect(hostView.players.some((p) => p.id === "p_000005")).toBe(false);
    await expect(svc.getSnapshot(waiting.code, "p_000005")).rejects.toMatchObject({ code: "KICKED", status: 403 });
    await expect(svc.joinRoom(waiting.code, null, "p_000005", "玩家5")).rejects.toMatchObject({ code: "KICKED" });
  });

  it("非房主不能踢人、开局、改密码或续桌", async () => {
    const snap = await svc.createRoom({ type: "normal", password: "", clientId: "p_000001", name: "房主" });
    await svc.joinRoom(snap.code, null, "p_000002", "玩家2");
    await expect(svc.dispatchAction(snap.code, "p_000002", { type: "kick_player", targetId: "p_000001" }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(svc.dispatchAction(snap.code, "p_000002", { type: "start_game" }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(svc.dispatchAction(snap.code, "p_000002", { type: "change_password", password: "x" }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(svc.dispatchAction(snap.code, "p_000002", { type: "extend_table", extraMinutes: 30 }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("等待开局需非房主玩家准备：未全部准备时房主不能开局，准备后可以开局并重置准备状态", async () => {
    const snap = await svc.createRoom({ type: "normal", clientId: "p_000001", name: "房主" });
    await svc.joinRoom(snap.code, null, "p_000002", "玩家2");

    // 新加入的非房主默认未准备，房主开局被拒绝
    const waiting = await svc.getSnapshot(snap.code, "p_000002");
    expect(waiting.players.find((p) => p.id === "p_000002")?.ready).toBe(false);
    await expect(svc.dispatchAction(snap.code, "p_000001", { type: "start_game" }))
      .rejects.toThrow("未准备");

    // 房主不能替自己切换准备
    await expect(svc.dispatchAction(snap.code, "p_000001", { type: "set_ready", ready: true }))
      .rejects.toThrow("房主无需准备");

    // 非房主准备后房主可以开局，开局后准备状态清空
    const readyRes = await svc.dispatchAction(snap.code, "p_000002", { type: "set_ready", ready: true });
    expect(readyRes.ok).toBe(true);
    expect((await svc.getSnapshot(snap.code, "p_000001")).players.find((p) => p.id === "p_000002")?.ready).toBe(true);
    await expect(svc.dispatchAction(snap.code, "p_000001", { type: "start_game" })).resolves.toMatchObject({ ok: true });
    const started = await svc.getSnapshot(snap.code, "p_000002");
    expect(started.status).toBe("playing");
    expect(started.players.every((p) => p.ready === false)).toBe(true);

    // 牌局进行中不能再修改准备状态
    await expect(svc.dispatchAction(snap.code, "p_000002", { type: "set_ready", ready: false }))
      .rejects.toThrow("牌局进行中");
  });

  it("UNO 拍键时间点晚于窗口截止时视为未拍，审判判定出牌者罚摸", () => {
    const room = makeRoom();
    room.players[0].hand = [makeCard("blue", "1", "last"), makeCard("red", "5", "play")];
    const played = playCard(room, DEFAULT_CONFIG, "p1", "play", undefined, NOW).room;
    expect(played.phase).toBe("uno_window");
    const lateCall = callUno(played, DEFAULT_CONFIG, "p1", NOW + 5000);
    expect(lateCall.error).toBeTruthy();
    // 下家 p2 在 3 秒窗口内审判成功；超过窗口后窗口关闭
    const judged = challengeUno(played, DEFAULT_CONFIG, "p2", "p1", NOW + 2500, () => 0.5);
    expect(judged.error).toBeUndefined();
    expect(judged.room.players[0].hand.length).toBe(3);
    expect(challengeUno(played, DEFAULT_CONFIG, "p2", "p1", NOW + 3001, () => 0.5).error).toBeTruthy();
  });
});
