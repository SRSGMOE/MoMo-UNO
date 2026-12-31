import { Redis } from "@upstash/redis";
import RedisClient from "ioredis";
import { DEFAULT_CONFIG, normalizeConfig } from "./config";
import { defaultAdmin, defaultStickers } from "./default-data";
import { hashPassword } from "./auth";
import type { AuditLog, Room, Sticker, SystemConfig, User } from "./types";
import type { DataStore } from "./store";

const PREFIX = "momo:";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class UpstashStore implements DataStore {
  private rest: Redis;
  private tcp: RedisClient | null = null;
  private localSubs = new Map<string, Set<(payload: unknown) => void>>();
  private localRoomSubs = new Set<(code: string, payload: unknown) => void>();
  private ready: Promise<void>;

  constructor() {
    if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
      throw new Error("缺少 UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN");
    }
    this.rest = new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN,
    });
    if (process.env.UPSTASH_REDIS_TCP_URL) {
      this.tcp = new RedisClient(process.env.UPSTASH_REDIS_TCP_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
      this.tcp.on("error", () => { /* 断线由 ioredis 自动重连 */ });
    }
    this.ready = this.seed();
  }

  private async seed() {
    await this.rest.set(PREFIX + "config", DEFAULT_CONFIG, { nx: true });
    await this.rest.set(PREFIX + "stickers", defaultStickers(), { nx: true });
    const users = await this.rest.get<Record<string, User> | null>(PREFIX + "users");
    if (!users) {
      const admin = defaultAdmin();
      admin.passwordHash = hashPassword(process.env.ADMIN_PASSWORD || "MomoUno@2026");
      await this.rest.set(PREFIX + "users", { [admin.id]: admin }, { nx: true });
    }
  }

  async getRoom(code: string) {
    await this.ready;
    return this.rest.get<Room | null>(PREFIX + "room:" + code.toUpperCase());
  }
  async saveRoom(room: Room) {
    await this.ready;
    await this.rest.set(PREFIX + "room:" + room.code.toUpperCase(), room, { ex: 60 * 60 * 6 });
  }
  async listRooms() {
    await this.ready;
    const keys = await this.rest.keys(PREFIX + "room:*");
    if (!keys.length) return [];
    const rooms = await this.rest.mget<Room[]>(...keys);
    return rooms.filter((r): r is Room => Boolean(r));
  }
  async deleteRoom(code: string) {
    await this.ready;
    await this.rest.del(PREFIX + "room:" + code.toUpperCase());
  }

  async getConfig() {
    await this.ready;
    const cfg = await this.rest.get<Partial<SystemConfig> | null>(PREFIX + "config");
    return normalizeConfig(cfg ?? undefined);
  }
  async saveConfig(config: SystemConfig) {
    await this.ready;
    await this.rest.set(PREFIX + "config", normalizeConfig(config));
  }

  async listStickers() {
    await this.ready;
    return (await this.rest.get<Sticker[]>(PREFIX + "stickers")) ?? [];
  }
  async saveSticker(sticker: Sticker) {
    await this.withLock("stickers", async () => {
      const list = await this.listStickers();
      const idx = list.findIndex((s) => s.id === sticker.id);
      if (idx >= 0) list[idx] = sticker; else list.push(sticker);
      await this.rest.set(PREFIX + "stickers", list);
    });
  }
  async deleteSticker(id: string) {
    await this.withLock("stickers", async () => {
      const list = (await this.listStickers()).filter((s) => s.id !== id);
      await this.rest.set(PREFIX + "stickers", list);
    });
  }

  private async readUsers(): Promise<Record<string, User>> {
    await this.ready;
    return (await this.rest.get<Record<string, User>>(PREFIX + "users")) ?? {};
  }
  async getUser(id: string) { return (await this.readUsers())[id] ?? null; }
  async findUserByUsername(username: string) {
    const users = await this.readUsers();
    return Object.values(users).find((u) => u.username.toLowerCase() === username.toLowerCase()) ?? null;
  }
  async listUsers() { return Object.values(await this.readUsers()); }
  async saveUser(user: User) {
    await this.withLock("users", async () => {
      const users = await this.readUsers();
      users[user.id] = user;
      await this.rest.set(PREFIX + "users", users);
    });
  }
  async deleteUser(id: string) {
    await this.withLock("users", async () => {
      const users = await this.readUsers();
      delete users[id];
      await this.rest.set(PREFIX + "users", users);
    });
  }

  async listAudit(limit = 100) {
    await this.ready;
    return (await this.rest.get<AuditLog[]>(PREFIX + "audit"))?.slice(0, limit) ?? [];
  }
  async appendAudit(log: AuditLog) {
    await this.withLock("audit", async () => {
      const list = await this.listAudit(500);
      list.unshift(log);
      await this.rest.set(PREFIX + "audit", list.slice(0, 500));
    });
  }

  async publish(channel: string, payload: unknown) {
    await this.ready;
    if (this.tcp) {
      await this.tcp.publish(PREFIX + "pub:" + channel, JSON.stringify(payload));
      return;
    }
    this.localSubs.get(channel)?.forEach((fn) => fn(payload));
    if (channel.startsWith("room:")) {
      const code = channel.slice(5);
      this.localRoomSubs.forEach((fn) => fn(code, payload));
    }
  }
  async subscribe(channel: string, handler: (payload: unknown) => void) {
    await this.ready;
    if (!this.tcp) {
      if (!this.localSubs.has(channel)) this.localSubs.set(channel, new Set());
      this.localSubs.get(channel)!.add(handler);
      return () => { this.localSubs.get(channel)?.delete(handler); };
    }
    const sub = new RedisClient(process.env.UPSTASH_REDIS_TCP_URL!, { lazyConnect: true, maxRetriesPerRequest: 1 });
    sub.on("error", () => { /* 自动重连 */ });
    sub.on("message", (_ch, message) => {
      try { handler(JSON.parse(message)); } catch { /* 忽略坏消息 */ }
    });
    await sub.subscribe(PREFIX + "pub:" + channel);
    return async () => { await sub.unsubscribe(); sub.disconnect(); };
  }
  async subscribeRooms(handler: (code: string, payload: unknown) => void) {
    await this.ready;
    if (!this.tcp) {
      this.localRoomSubs.add(handler);
      return () => { this.localRoomSubs.delete(handler); };
    }
    const sub = new RedisClient(process.env.UPSTASH_REDIS_TCP_URL!, { lazyConnect: true, maxRetriesPerRequest: 1 });
    sub.on("error", () => { /* 自动重连 */ });
    sub.on("pmessage", (_pattern, channel, message) => {
      try {
        const code = channel.replace(PREFIX + "pub:room:", "");
        handler(code, JSON.parse(message));
      } catch { /* 忽略坏消息 */ }
    });
    await sub.psubscribe(PREFIX + "pub:room:*");
    return async () => { await sub.punsubscribe(); sub.disconnect(); };
  }

  async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    await this.ready;
    const lockKey = PREFIX + "lock:" + key;
    const token = Math.random().toString(36).slice(2);
    const deadline = Date.now() + 5000;
    let acquired = false;
    while (Date.now() < deadline) {
      const ok = await this.rest.set(lockKey, token, { nx: true, px: 3000 });
      if (ok === "OK") { acquired = true; break; }
      await sleep(25);
    }
    if (!acquired) throw new Error("操作繁忙，请稍后再试");
    try {
      return await fn();
    } finally {
      const current = await this.rest.get<string>(lockKey);
      if (current === token) await this.rest.del(lockKey);
    }
  }
}
