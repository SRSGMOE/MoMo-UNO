import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_ADMIN_PASSWORD,
  DEFAULT_ADMIN_TOTP_SECRET,
  DEV_SESSION_SECRET,
  getAdminPassword,
  getAdminTotpSecret,
  getRedisCredentials,
  getSessionSecret,
} from "@/lib/env";

const KEYS = [
  "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "UPSTASH_REDIS_TCP_URL",
  "KV_REST_API_URL", "KV_REST_API_TOKEN", "REDIS_URL",
  "SESSION_SECRET", "ADMIN_PASSWORD", "ADMIN_TOTP_SECRET", "NODE_ENV",
];

const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  (process.env as Record<string, string | undefined>).NODE_ENV = "test";
});

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("环境变量自动兼容", () => {
  it("自动识别 Vercel Marketplace 注入的 KV_REST_API_* 与 REDIS_URL", () => {
    process.env.KV_REST_API_URL = "https://momo.upstash.io";
    process.env.KV_REST_API_TOKEN = "tok_marketplace";
    process.env.REDIS_URL = "rediss://default:momo.upstash.io:6379";

    const creds = getRedisCredentials();
    expect(creds.restUrl).toBe("https://momo.upstash.io");
    expect(creds.restToken).toBe("tok_marketplace");
    expect(creds.tcpUrl).toBe("rediss://default:momo.upstash.io:6379");
    expect(creds.hasRest).toBe(true);
  });

  it("显式 UPSTASH_REDIS_REST_* 优先于 Marketplace 别名", () => {
    process.env.KV_REST_API_URL = "https://marketplace.upstash.io";
    process.env.KV_REST_API_TOKEN = "tok_marketplace";
    process.env.UPSTASH_REDIS_REST_URL = "https://explicit.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "tok_explicit";

    const creds = getRedisCredentials();
    expect(creds.restUrl).toBe("https://explicit.upstash.io");
    expect(creds.restToken).toBe("tok_explicit");
  });

  it("非 redis:// 的 REDIS_URL 不会被误当成 TCP 地址", () => {
    process.env.KV_REST_API_URL = "https://momo.upstash.io";
    process.env.KV_REST_API_TOKEN = "tok";
    process.env.REDIS_URL = "https://momo.upstash.io";

    expect(getRedisCredentials().tcpUrl).toBe("");
  });

  it("默认管理员密码为 momouno、TOTP 密钥为 114514，且环境变量可覆盖", () => {
    expect(DEFAULT_ADMIN_PASSWORD).toBe("momouno");
    expect(DEFAULT_ADMIN_TOTP_SECRET).toBe("114514");
    expect(getAdminPassword()).toBe("momouno");
    expect(getAdminTotpSecret()).toBe("114514");

    process.env.ADMIN_PASSWORD = "StrongPass@2026";
    process.env.ADMIN_TOTP_SECRET = "CUSTOMSECRET123";
    expect(getAdminPassword()).toBe("StrongPass@2026");
    expect(getAdminTotpSecret()).toBe("CUSTOMSECRET123");
  });

  it("显式关闭 TOTP 时返回 undefined", () => {
    for (const val of ["off", "OFF", "none", ""]) {
      process.env.ADMIN_TOTP_SECRET = val;
      expect(getAdminTotpSecret()).toBeUndefined();
    }
  });

  it("生产环境自动从 Upstash 凭据派生稳定 SESSION_SECRET，无需手动配置", () => {
    expect(getSessionSecret()).toBe(DEV_SESSION_SECRET);
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    const derived = getSessionSecret();
    expect(derived).not.toBe(DEV_SESSION_SECRET);
    expect(derived.length).toBeGreaterThan(20);
    // 同一凭据下多实例派生结果一致
    expect(getSessionSecret()).toBe(derived);
    process.env.KV_REST_API_TOKEN = "tok_a";
    const derivedA = getSessionSecret();
    process.env.KV_REST_API_TOKEN = "tok_b";
    expect(getSessionSecret()).not.toBe(derivedA);

    process.env.SESSION_SECRET = "long-random-secret";
    expect(getSessionSecret()).toBe("long-random-secret");
  });
});
