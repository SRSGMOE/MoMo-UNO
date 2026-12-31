/**
 * 环境变量统一解析：
 * - Vercel Marketplace 安装 Upstash 后注入 KV_REST_API_URL / KV_REST_API_TOKEN / REDIS_URL
 * - 手工配置或本地 .env 可使用 UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN / UPSTASH_REDIS_TCP_URL
 * - 管理员密码与 TOTP 密钥有固定默认值，SESSION_SECRET 可由 Upstash 凭据自动派生
 * 两套命名自动兼容，无需手动添加别名变量。
 */
import crypto from "crypto";
import {
  DEV_ADMIN_PASSWORD,
  DEV_SESSION_SECRET,
  DEFAULT_ADMIN_PASSWORD,
  DEFAULT_ADMIN_TOTP_SECRET,
} from "./constants";

export {
  DEV_ADMIN_PASSWORD,
  DEV_SESSION_SECRET,
  DEFAULT_ADMIN_PASSWORD,
  DEFAULT_ADMIN_TOTP_SECRET,
};

export interface RedisCredentials {
  restUrl: string;
  restToken: string;
  /** 仅当值为 redis:// 或 rediss:// 时视为有效的 TCP 地址 */
  tcpUrl: string;
  hasRest: boolean;
}

export function getRedisCredentials(): RedisCredentials {
  const restUrl = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const restToken = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
  const tcpCandidate = process.env.UPSTASH_REDIS_TCP_URL || process.env.REDIS_URL || "";
  const tcpUrl = /^rediss?:\/\//i.test(tcpCandidate) ? tcpCandidate : "";
  return { restUrl, restToken, tcpUrl, hasRest: Boolean(restUrl && restToken) };
}

export function getSessionSecret(): string {
  const explicit = process.env.SESSION_SECRET;
  if (explicit) return explicit;
  if (process.env.NODE_ENV !== "production") return DEV_SESSION_SECRET;
  // 生产环境自动派生：绑定 Upstash REST Token，保证多实例签名一致，无需手动配置
  const base = getRedisCredentials().restToken || DEV_SESSION_SECRET;
  return crypto.createHmac("sha256", base).update("momo-uno-session-v1").digest("base64url");
}

export function getAdminPassword(): string {
  return process.env.ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD;
}

/**
 * 默认密钥为 114514；显式设为 off / none / 空字符串可关闭 TOTP。
 */
export function getAdminTotpSecret(): string | undefined {
  const raw = process.env.ADMIN_TOTP_SECRET ?? DEFAULT_ADMIN_TOTP_SECRET;
  const value = raw.trim();
  if (!value || value.toLowerCase() === "off" || value.toLowerCase() === "none") return undefined;
  return value;
}

export function getCronSecret(): string {
  return process.env.CRON_SECRET || "";
}
