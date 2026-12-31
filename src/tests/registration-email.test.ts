import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, setStoreForTest } from "@/lib/store";
import { UnoService } from "@/lib/service";

let store: MemoryStore;
let svc: UnoService;

beforeEach(() => {
  store = new MemoryStore();
  setStoreForTest(store);
  svc = new UnoService(store);
});

const alice = {
  username: "alice_mail",
  password: "secret123",
  confirmPassword: "secret123",
  email: "Alice@Example.com",
};

describe("开放注册开关与邮箱验证", () => {
  it("管理后台可关闭/开放注册，关闭后服务端拒绝注册与发送注册验证码", async () => {
    await svc.adminUpdateConfig({ allowRegistration: false }, "管理员");
    await expect(svc.register(alice)).rejects.toMatchObject({ code: "REGISTRATION_CLOSED" });
    await expect(svc.sendEmailCode({ purpose: "register", email: alice.email })).rejects.toMatchObject({ code: "REGISTRATION_CLOSED" });

    await svc.adminUpdateConfig({ allowRegistration: true }, "管理员");
    await expect(svc.register(alice)).resolves.toMatchObject({ username: alice.username });
  });

  it("开放注册且开启邮箱验证时：必须携带正确验证码，验证码注册后失效", async () => {
    await svc.adminUpdateConfig({ emailVerifyRegister: true }, "管理员");

    await expect(svc.register(alice)).rejects.toMatchObject({ code: "EMAIL_CODE_REQUIRED" });

    const sent = await svc.sendEmailCode({ purpose: "register", email: alice.email });
    expect(sent.debugCode).toMatch(/^\d{6}$/);
    await expect(store.getEmailCode("register:alice@example.com")).resolves.toBeTruthy();

    await expect(svc.register({ ...alice, emailCode: "000000" === sent.debugCode ? "111111" : "000000" }))
      .rejects.toMatchObject({ code: "EMAIL_CODE_INVALID" });

    const user = await svc.register({ ...alice, emailCode: sent.debugCode });
    expect(user.email).toBe("Alice@Example.com");
    expect(await store.getEmailCode("register:alice@example.com")).toBeNull();

    // 邮箱唯一：同邮箱不可再次注册或发送注册验证码
    const sent2 = await svc.sendEmailCode({ purpose: "register", email: "alice2@example.com" });
    expect(sent2.debugCode).toBeTruthy();
    await expect(svc.sendEmailCode({ purpose: "register", email: alice.email })).rejects.toMatchObject({ code: "EMAIL_TAKEN" });
  });

  it("验证码发送冷却与配置范围约束", async () => {
    await svc.adminUpdateConfig({ emailVerifyRegister: true }, "管理员");
    const first = await svc.sendEmailCode({ purpose: "register", email: alice.email });
    expect(first.cooldownSeconds).toBeGreaterThanOrEqual(10);
    await expect(svc.sendEmailCode({ purpose: "register", email: alice.email })).rejects.toMatchObject({ code: "EMAIL_COOLDOWN" });

    const cfg = await svc.adminUpdateConfig({ emailCodeTtlSeconds: 5, emailCodeCooldownSeconds: 999 }, "管理员");
    expect(cfg.emailCodeTtlSeconds).toBe(60);
    expect(cfg.emailCodeCooldownSeconds).toBe(300);
  });

  it("找回密码：校验账号与邮箱匹配，邮箱验证码重置后新密码可登录", async () => {
    const user = await svc.register(alice);
    await expect(svc.sendEmailCode({ purpose: "reset", username: user.username, email: "wrong@example.com" }))
      .rejects.toMatchObject({ code: "ACCOUNT_EMAIL_MISMATCH" });
    await expect(svc.sendEmailCode({ purpose: "reset", username: "nobody", email: alice.email }))
      .rejects.toMatchObject({ code: "ACCOUNT_EMAIL_MISMATCH" });

    const sent = await svc.sendEmailCode({ purpose: "reset", username: user.username, email: "alice@example.com" });
    expect(sent.debugCode).toMatch(/^\d{6}$/);

    await expect(svc.resetPassword({
      username: user.username, email: "alice@example.com", code: "999999" === sent.debugCode ? "888888" : "999999",
      password: "newpass456", confirmPassword: "newpass456",
    })).rejects.toMatchObject({ code: "EMAIL_CODE_INVALID" });

    await svc.resetPassword({
      username: user.username, email: "alice@example.com", code: sent.debugCode!,
      password: "newpass456", confirmPassword: "newpass456",
    });
    await expect(svc.playerLogin(user.username, "secret123")).rejects.toMatchObject({ code: "AUTH_FAILED" });
    await expect(svc.playerLogin(user.username, "newpass456")).resolves.toMatchObject({ id: user.id });

    // 验证码使用后失效
    await expect(svc.resetPassword({
      username: user.username, email: "alice@example.com", code: sent.debugCode!,
      password: "another789", confirmPassword: "another789",
    })).rejects.toMatchObject({ code: "EMAIL_CODE_REQUIRED" });
  });

  it("关闭找回密码邮箱验证后，找回密码流程不可用", async () => {
    const user = await svc.register(alice);
    await svc.adminUpdateConfig({ emailVerifyReset: false }, "管理员");
    await expect(svc.sendEmailCode({ purpose: "reset", username: user.username, email: alice.email }))
      .rejects.toMatchObject({ code: "RESET_DISABLED" });
    await expect(svc.resetPassword({
      username: user.username, email: alice.email, code: "123456",
      password: "newpass456", confirmPassword: "newpass456",
    })).rejects.toMatchObject({ code: "RESET_DISABLED" });
  });
});
