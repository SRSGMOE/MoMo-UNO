import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, normalizeConfig } from "@/lib/config";
import { applyTimeout, playCard, advanceTurn } from "@/lib/engine";
import { makeCard, makeRoom } from "./helpers";

const NOW = 1_000_000;

describe("双计时与超时", () => {
  it("正常回合为 10 秒，超时后罚摸并推进，且超时者下次受限 5 秒", () => {
    const room = makeRoom();
    expect(room.turnDurationSec).toBe(10);
    expect(room.turnDeadlineMs).toBe(NOW + 10_000);

    const res = applyTimeout(room, DEFAULT_CONFIG, NOW + 10_001, () => 0.5);
    expect(res.room.players[0].hand).toHaveLength(2);
    expect(res.room.players[0].restrictedTurns).toBe(1);
    expect(res.room.currentTurnIndex).toBe(1);
    expect(res.room.turnDurationSec).toBe(10);

    // 轮完一圈回到 p1 时，倒计时缩短为 5 秒
    let r = res.room;
    for (let i = 1; i <= 3; i++) {
      r = applyTimeout(r, DEFAULT_CONFIG, r.turnDeadlineMs! + 1, () => 0.5).room;
    }
    expect(r.players[0].restrictedTurns).toBe(1);
    // 手动将回合指向 p1 验证 5 秒设置
    advanceTurn(r, DEFAULT_CONFIG, NOW + 60_000, 0);
    expect(r.turnDurationSec).toBe(5);
  });

  it("受限玩家成功出牌后消耗一次受限状态", () => {
    const room = makeRoom();
    room.players[0].restrictedTurns = 1;
    room.players[0].hand = [makeCard("red", "5", "p"), makeCard("blue", "1")];
    const res = playCard(room, DEFAULT_CONFIG, "p1", "p", undefined, NOW);
    expect(res.error).toBeUndefined();
    expect(res.room.players[0].restrictedTurns).toBe(0);
  });

  it("桌时到期直接结束牌局并禁止继续出牌", () => {
    const room = makeRoom();
    const res = applyTimeout(room, DEFAULT_CONFIG, NOW + 60 * 60_000 + 1);
    expect(res.room.status).toBe("finished");
    expect(res.room.turnDeadlineMs).toBeNull();
    const play = playCard(res.room, DEFAULT_CONFIG, "p1", "nonexistent", undefined, NOW + 60 * 60_000 + 2);
    expect(play.error).toContain("不在出牌阶段");
  });

  it("配置冲突自动收敛：受限秒数不得超过正常秒数，UNO 窗口不得超过正常秒数", () => {
    const cfg = normalizeConfig({
      maxTables: 500,
      normalTurnSeconds: 8,
      restrictedTurnSeconds: 20,
      unoWindowSeconds: 30,
    });
    expect(cfg.maxTables).toBe(100);
    expect(cfg.normalTurnSeconds).toBe(8);
    expect(cfg.restrictedTurnSeconds).toBe(8);
    expect(cfg.unoWindowSeconds).toBe(8);
    expect(normalizeConfig({ maxTables: 0 }).maxTables).toBe(1);
  });
});
