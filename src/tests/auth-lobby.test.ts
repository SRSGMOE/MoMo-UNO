import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, setStoreForTest } from "@/lib/store";
import { UnoService } from "@/lib/service";
import { AVATARS } from "@/lib/default-data";

let store: MemoryStore;
let svc: UnoService;

beforeEach(() => {
  store = new MemoryStore();
  setStoreForTest(store);
  svc = new UnoService(store);
});

const baseRegister = {
  username: "alice_01",
  password: "secret123",
  confirmPassword: "secret123",
  email: "alice@example.com",
};

describe("大厅注册账号与状态栏", () => {
  it("内置头像为指定的 12 个 emoji", () => {
    expect(AVATARS).toEqual(["🐯", "🐱", "🐶", "🐣", "🐵", "🐷", "🍭", "🍔", "🍉", "🍓", "🤡", "😈"]);
    expect(new Set(AVATARS).size).toBe(12);
  });

  it("注册成功：默认随机英文昵称与系统头像，可登录且密码哈希不下发", async () => {
    const user = await svc.register(baseRegister);
    expect(user.username).toBe("alice_01");
    expect(user.email).toBe("alice@example.com");
    expect(user.nickname).toMatch(/^[A-Za-z]{3,16}$/);
    expect(AVATARS).toContain(user.avatar);
    expect(user.role).toBe("player");
    expect("passwordHash" in user).toBe(false);

    const logged = await svc.playerLogin("alice_01", "secret123");
    expect(logged.id).toBe(user.id);
    expect(logged.nickname).toBe(user.nickname);
  });

  it("注册校验：密码不一致、邮箱格式、重复账号、保留账号、非法头像", async () => {
    await expect(svc.register({ ...baseRegister, confirmPassword: "different" }))
      .rejects.toMatchObject({ code: "PASSWORD_MISMATCH" });
    await expect(svc.register({ ...baseRegister, email: "not-an-email" }))
      .rejects.toMatchObject({ code: "INVALID_EMAIL" });
    await expect(svc.register({ ...baseRegister, username: "admin" }))
      .rejects.toMatchObject({ code: "USERNAME_RESERVED" });
    await expect(svc.register({ ...baseRegister, avatar: "custom.png" }))
      .rejects.toMatchObject({ code: "INVALID_AVATAR" });

    await svc.register(baseRegister);
    await expect(svc.register({ ...baseRegister, username: "ALICE_01" }))
      .rejects.toMatchObject({ code: "USERNAME_TAKEN" });
  });

  it("登录失败与封禁账号无法登录", async () => {
    await expect(svc.playerLogin("nobody", "secret123")).rejects.toMatchObject({ code: "AUTH_FAILED" });
    const user = await svc.register(baseRegister);
    await expect(svc.playerLogin("alice_01", "wrong-pass")).rejects.toMatchObject({ code: "AUTH_FAILED" });

    await svc.adminSaveUser({ id: user.id, status: "banned", banReason: "刷屏" }, "测试管理员");
    await expect(svc.playerLogin("alice_01", "secret123")).rejects.toMatchObject({ code: "USER_BANNED" });
    expect(await svc.getPlayerProfile(user.id)).toBeNull();
  });

  it("我的信息：仅允许修改昵称与系统自带头像，未登录不能修改", async () => {
    const user = await svc.register({ ...baseRegister, nickname: "Ace", avatar: "🐯" });
    expect(user.nickname).toBe("Ace");
    expect(user.avatar).toBe("🐯");

    const updated = await svc.updatePlayerProfile(user.id, { nickname: "NewName", avatar: "🐱" });
    expect(updated.nickname).toBe("NewName");
    expect(updated.avatar).toBe("🐱");

    await expect(svc.updatePlayerProfile(user.id, { avatar: "http://evil/a.png" }))
      .rejects.toMatchObject({ code: "INVALID_AVATAR" });
    await expect(svc.updatePlayerProfile("p_guest_0001", { nickname: "x" }))
      .rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("状态栏统计在线桌数与在线人数", async () => {
    expect(await svc.getPublicStats()).toEqual({ onlineTables: 0, onlinePlayers: 0 });
    const room = await svc.createRoom({ type: "normal", clientId: "p_000001", name: "房主1" });
    await svc.joinRoom(room.code, null, "p_000002", "玩家2");
    expect(await svc.getPublicStats()).toEqual({ onlineTables: 1, onlinePlayers: 2 });

    await svc.leaveRoom(room.code, "p_000001");
    await svc.leaveRoom(room.code, "p_000002");
    expect(await svc.getPublicStats()).toEqual({ onlineTables: 0, onlinePlayers: 0 });
  });
});
