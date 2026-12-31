import crypto from "crypto";
import type { User } from "./types";

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expected] = stored.split(":");
  if (!salt || !expected) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expected, "hex");
  if (actual.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actual, expectedBuf);
}

function b64url(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

export function createSessionToken(adminId: string, secret: string, ttlMs = 12 * 3600_000): string {
  const payload = b64url(JSON.stringify({ sub: adminId, exp: Date.now() + ttlMs }));
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined, secret: string): string | null {
  if (!token || !secret) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(sig, "base64url");
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: string; exp?: number };
    if (!data.sub || !data.exp || data.exp < Date.now()) return null;
    return data.sub;
  } catch {
    return null;
  }
}

export function generateTotpSecret(): string {
  return crypto.randomBytes(10).toString("base64url").toUpperCase().slice(0, 16);
}

export function verifyTotp(secret: string | undefined, code: string, now = Date.now()): boolean {
  if (!secret) return true;
  if (!/^\d{6}$/.test(code)) return false;
  const step = Math.floor(now / 30_000);
  for (const offset of [-1, 0, 1]) {
    const counter = Buffer.alloc(8);
    counter.writeUInt32BE((step + offset) >>> 0, 4);
    const hmac = crypto.createHmac("sha1", secret).update(counter).digest();
    const index = hmac[hmac.length - 1] & 0x0f;
    const otp = ((hmac.readUInt32BE(index) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
    if (otp === code) return true;
  }
  return false;
}

export function sanitizeUser(user: User): Omit<User, "passwordHash"> {
  const { passwordHash: _ignored, ...rest } = user;
  return rest;
}
