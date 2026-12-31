import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, setStoreForTest } from "@/lib/store";
import { UnoService, ServiceError } from "@/lib/service";
import { defaultStickers } from "@/lib/default-data";
import { generateTotp } from "./totp-helper";

let store: MemoryStore;
let svc: UnoService;

beforeEach(() => {
  store = new MemoryStore();
  setStoreForTest(store);
  svc = new UnoService(store);
});

async function admin() {
  const code = generateTotp(process.env.ADMIN_TOTP_SECRET || "114514");
  return svc.adminLogin("admin", process.env.ADMIN_PASSWORD || "momouno", code);
}

describe("管理员后台与资源限制", () => {
  it("最多同时在线桌数限制生效，且可在 1~100 间动态调整", async () => {
    const a = await admin();
    await svc.adminUpdateConfig({ maxTables: 2 }, a.user.nickname);
    await svc.createRoom({ type: "normal", clientId: "p_000001", name: "房主1" });
    await svc.createRoom({ type: "normal", clientId: "p_000002", name: "房主2" });
    await expect(svc.createRoom({ type: "normal", clientId: "p_000003", name: "房主3" }))
      .rejects.toMatchObject({ code: "TABLE_LIMIT" });

    await svc.adminUpdateConfig({ maxTables: 100 }, a.user.nickname);
    await expect(svc.createRoom({ type: "normal", clientId: "p_000003", name: "房主3" })).resolves.toBeTruthy();
    const cfg = await svc.adminUpdateConfig({ maxTables: 999 }, a.user.nickname);
    expect(cfg.maxTables).toBe(100);
  });

  it("表情包全服统一：只能发送管理员启用的表情，拒绝自定义表情", async () => {
    const a = await admin();
    const snap = await svc.createRoom({ type: "normal", clientId: "p_000001", name: "房主1" });
    const sticker = defaultStickers()[0];
    const ok = await svc.dispatchAction(snap.code, "p_000001", { type: "send_sticker", stickerId: sticker.id });
    expect(ok.ok).toBe(true);
    await expect(svc.dispatchAction(snap.code, "p_000001", { type: "send_sticker", stickerId: "custom-upload" }))
      .rejects.toMatchObject({ code: "STICKER_NOT_FOUND" });

    await svc.adminSaveSticker({ ...sticker, enabled: false }, a.user.nickname);
    await expect(svc.dispatchAction(snap.code, "p_000001", { type: "send_sticker", stickerId: sticker.id }))
      .rejects.toMatchObject({ code: "STICKER_NOT_FOUND" });
  });

  it("用户管理：添加、编辑、封禁后无法建房或加入，解封后恢复", async () => {
    const a = await admin();
    const created = await svc.adminSaveUser({ username: "alice", nickname: "爱丽丝", role: "player" }, a.user.nickname);
    await svc.adminSaveUser({ id: created.id, status: "banned", banReason: "刷屏" }, a.user.nickname);
    await expect(svc.ensurePlayer(created.id, "爱丽丝")).rejects.toMatchObject({ code: "USER_BANNED" });

    await svc.adminSaveUser({ id: created.id, status: "active" }, a.user.nickname);
    const user = await svc.ensurePlayer(created.id, "爱丽丝");
    expect(user.status).toBe("active");
  });

  it("初始管理员不可降级或删除，且所有操作写入审计日志", async () => {
    const a = await admin();
    await expect(svc.adminSaveUser({ id: "admin-root", role: "player" }, a.user.nickname)).rejects.toBeInstanceOf(ServiceError);
    await expect(svc.adminDeleteUser("admin-root", a.user.nickname)).rejects.toBeInstanceOf(ServiceError);
    await svc.adminUpdateConfig({ maxTables: 6 }, a.user.nickname);
    const logs = await svc.adminListAudit();
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.some((l) => l.action === "update_config")).toBe(true);
  });

  it("管理员 TOTP 二次验证可用", async () => {
    const secret = "JBSWY3DPEHPK3PXP";
    process.env.ADMIN_TOTP_SECRET = secret;
    const code = generateTotp(secret);
    await expect(svc.adminLogin("admin", process.env.ADMIN_PASSWORD || "momouno", "000000"))
      .rejects.toMatchObject({ code: "TOTP_FAILED" });
    await expect(svc.adminLogin("admin", process.env.ADMIN_PASSWORD || "momouno", code))
      .resolves.toHaveProperty("token");
    delete process.env.ADMIN_TOTP_SECRET;
  });

  it("默认 TOTP 密钥 114514 与浏览器端生成的验证码一致", async () => {
    const { generateTotpCode } = await import("@/lib/totp-client");
    const now = Date.now();
    const code = await generateTotpCode("114514", now);
    expect(code).toBe(generateTotp("114514", now));
    await expect(svc.adminLogin("admin", "momouno", code)).resolves.toHaveProperty("token");
  });

  it("快照按玩家裁剪手牌，不泄露他人牌面", async () => {
    const snap = await svc.createRoom({ type: "normal", clientId: "p_000001", name: "房主1" });
    await svc.joinRoom(snap.code, null, "p_000002", "玩家2");
    const view = await svc.getSnapshot(snap.code, "p_000002");
    expect(view.myHand).toEqual([]);
    expect(view.myConfig.maxTables).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(view)).not.toContain('"hand":[');
  });

  it("被房主踢出的玩家无法重新加入；房主退出后自动转让", async () => {
    const snap = await svc.createRoom({ type: "normal", clientId: "p_000001", name: "房主1" });
    await svc.joinRoom(snap.code, null, "p_000002", "玩家2");
    await svc.joinRoom(snap.code, null, "p_000003", "玩家3");
    await svc.dispatchAction(snap.code, "p_000001", { type: "kick_player", targetId: "p_000002" });
    await expect(svc.joinRoom(snap.code, null, "p_000002", "玩家2")).rejects.toMatchObject({ code: "KICKED" });

    await svc.leaveRoom(snap.code, "p_000001");
    const view = await svc.getSnapshot(snap.code, "p_000003");
    expect(view.hostId).toBe("p_000003");
    expect(view.playerCount).toBe(1);
  });
});
