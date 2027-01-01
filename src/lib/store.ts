import { DEFAULT_CONFIG, normalizeConfig } from "./config";
import { defaultAdmin, defaultStickers, migrateDefaultStickers, STICKER_CATALOG_VERSION } from "./default-data";
import type { AuditLog, EmailVerification, Room, Sticker, SystemConfig, User } from "./types";
import { hashPassword } from "./auth";
import { getAdminPassword, getRedisCredentials } from "./env";
import { UpstashStore } from "./upstash-store";

export interface DataStore {
  getRoom(code: string): Promise<Room | null>;
  saveRoom(room: Room): Promise<void>;
  listRooms(): Promise<Room[]>;
  deleteRoom(code: string): Promise<void>;

  getConfig(): Promise<SystemConfig>;
  saveConfig(config: SystemConfig): Promise<void>;

  listStickers(): Promise<Sticker[]>;
  saveSticker(sticker: Sticker): Promise<void>;
  deleteSticker(id: string): Promise<void>;

  getUser(id: string): Promise<User | null>;
  findUserByUsername(username: string): Promise<User | null>;
  listUsers(): Promise<User[]>;
  saveUser(user: User): Promise<void>;
  deleteUser(id: string): Promise<void>;

  getEmailCode(key: string): Promise<EmailVerification | null>;
  saveEmailCode(key: string, record: EmailVerification): Promise<void>;
  deleteEmailCode(key: string): Promise<void>;

  listAudit(limit?: number): Promise<AuditLog[]>;
  appendAudit(log: AuditLog): Promise<void>;

  publish(channel: string, payload: unknown): Promise<void>;
  subscribe(channel: string, handler: (payload: unknown) => void): Promise<() => void>;
  subscribeRooms(handler: (code: string, payload: unknown) => void): Promise<() => void>;
  withLock<T>(key: string, fn: () => Promise<T>): Promise<T>;
}

export class MemoryStore implements DataStore {
  private rooms = new Map<string, Room>();
  private config: SystemConfig = { ...DEFAULT_CONFIG };
  private stickers = new Map<string, Sticker>();
  /** 当前内存里的内置表情目录版本；旧进程热更新后该字段可能为 undefined，会触发一次目录迁移 */
  private stickerCatalogVersion: number = STICKER_CATALOG_VERSION;
  private users = new Map<string, User>();
  private emailCodes = new Map<string, EmailVerification>();
  private audit: AuditLog[] = [];
  private subscribers = new Map<string, Set<(payload: unknown) => void>>();
  private roomSubscribers = new Set<(code: string, payload: unknown) => void>();
  private locks = new Map<string, Promise<unknown>>();

  constructor(seed = true) {
    if (!seed) return;
    defaultStickers().forEach((s) => this.stickers.set(s.id, s));
    const admin = defaultAdmin();
    admin.passwordHash = hashPassword(getAdminPassword());
    this.users.set(admin.id, admin);
  }

  async getRoom(code: string) { return this.rooms.get(code) ?? null; }
  async saveRoom(room: Room) { this.rooms.set(room.code, structuredClone(room)); }
  async listRooms() { return [...this.rooms.values()].map((r) => structuredClone(r)); }
  async deleteRoom(code: string) { this.rooms.delete(code); }

  async getConfig() { return normalizeConfig(this.config); }
  async saveConfig(config: SystemConfig) { this.config = normalizeConfig(config); }

  /** 把旧版内置表情迁移到当前默认目录（保留管理员自定义表情） */
  private ensureStickerCatalog() {
    if (this.stickerCatalogVersion === STICKER_CATALOG_VERSION) return;
    const current = [...this.stickers.values()].sort((a, b) => a.sortOrder - b.sortOrder);
    const migrated = migrateDefaultStickers(current);
    this.stickers.clear();
    migrated.forEach((s) => this.stickers.set(s.id, s));
    this.stickerCatalogVersion = STICKER_CATALOG_VERSION;
  }

  async listStickers() { this.ensureStickerCatalog(); return [...this.stickers.values()].sort((a, b) => a.sortOrder - b.sortOrder); }
  async saveSticker(sticker: Sticker) { this.ensureStickerCatalog(); this.stickers.set(sticker.id, structuredClone(sticker)); }
  async deleteSticker(id: string) { this.ensureStickerCatalog(); this.stickers.delete(id); }

  async getUser(id: string) { return this.users.get(id) ?? null; }
  async findUserByUsername(username: string) {
    return [...this.users.values()].find((u) => u.username.toLowerCase() === username.toLowerCase()) ?? null;
  }
  async listUsers() { return [...this.users.values()]; }
  async saveUser(user: User) { this.users.set(user.id, structuredClone(user)); }
  async deleteUser(id: string) { this.users.delete(id); }

  async getEmailCode(key: string) {
    const record = this.emailCodes.get(key);
    if (!record) return null;
    if (record.expiresAt <= Date.now()) {
      this.emailCodes.delete(key);
      return null;
    }
    return structuredClone(record);
  }
  async saveEmailCode(key: string, record: EmailVerification) {
    this.emailCodes.set(key, structuredClone(record));
  }
  async deleteEmailCode(key: string) { this.emailCodes.delete(key); }

  async listAudit(limit = 100) { return this.audit.slice(0, limit); }
  async appendAudit(log: AuditLog) { this.audit.unshift(log); this.audit = this.audit.slice(0, 500); }

  async publish(channel: string, payload: unknown) {
    this.subscribers.get(channel)?.forEach((fn) => fn(payload));
    if (channel.startsWith("room:")) {
      const code = channel.slice(5);
      this.roomSubscribers.forEach((fn) => fn(code, payload));
    }
  }
  async subscribe(channel: string, handler: (payload: unknown) => void) {
    if (!this.subscribers.has(channel)) this.subscribers.set(channel, new Set());
    this.subscribers.get(channel)!.add(handler);
    return () => { this.subscribers.get(channel)?.delete(handler); };
  }
  async subscribeRooms(handler: (code: string, payload: unknown) => void) {
    this.roomSubscribers.add(handler);
    return () => { this.roomSubscribers.delete(handler); };
  }
  async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((res) => { release = res; });
    const chain = prev.then(() => current);
    this.locks.set(key, chain);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(key) === chain) this.locks.delete(key);
    }
  }
}

let singleton: DataStore | null = null;

export function getStore(): DataStore {
  if (singleton) return singleton;
  const driver = process.env.UNO_STORE_DRIVER;
  const { hasRest } = getRedisCredentials();
  if (driver === "upstash" || (!driver && hasRest)) {
    singleton = new UpstashStore();
  } else {
    singleton = new MemoryStore();
  }
  return singleton;
}

export function setStoreForTest(store: DataStore | null) {
  singleton = store;
}
