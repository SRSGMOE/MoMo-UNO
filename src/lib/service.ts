import crypto from "crypto";
import { ROOM_CAPACITY, normalizeConfig } from "./config";
import { AVATARS } from "./default-data";
import { hashPassword, verifyPassword, verifyTotp, createSessionToken } from "./auth";
import { getAdminTotpSecret, getSessionSecret } from "./env";
import {
  advanceTurn, applyTimeout, buildRoomSnapshot, callUno, challengeUno,
  drawCard, kickPlayer, playCard, startGame as engineStartGame,
} from "./engine";
import { getStore, type DataStore } from "./store";
import type {
  ActionResult, AuditLog, GameAction, GameEvent, PersonalSnapshot, Room,
  RoomSnapshot, RoomType, Sticker, SystemConfig, User,
} from "./types";

export class ServiceError extends Error {
  constructor(message: string, public code = "BAD_REQUEST", public status = 400) {
    super(message);
  }
}

const BANNED_WORDS = ["傻逼", "垃圾", "滚蛋", "去死"];
const nowId = () => crypto.randomUUID();

function randomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function activeRooms(rooms: Room[]): Room[] {
  return rooms.filter((r) => r.status !== "finished" && r.players.length > 0);
}

function sanitizeText(text: string): string {
  const clean = text.trim().slice(0, 120);
  for (const word of BANNED_WORDS) {
    if (clean.includes(word)) throw new ServiceError("发言包含不友好词语，请修改后再发", "SENSITIVE_WORD");
  }
  return clean;
}

export class UnoService {
  constructor(private store: DataStore = getStore()) {}

  private async audit(adminName: string, action: string, target: string, detail: string) {
    const log: AuditLog = { id: nowId(), adminId: "admin", adminName, action, target, detail, createdAt: Date.now() };
    await this.store.appendAudit(log);
  }

  /** 首次进入自动建档，便于管理员统一封禁/编辑 */
  async ensurePlayer(clientId: string, name: string, avatar?: string): Promise<User> {
    const existing = await this.store.getUser(clientId);
    if (existing) {
      if (existing.status === "banned") {
        throw new ServiceError(`账号已被封禁：${existing.banReason || "请联系管理员"}`, "USER_BANNED", 403);
      }
      return existing;
    }
    const user: User = {
      id: clientId,
      username: `guest_${clientId.slice(0, 8)}`,
      nickname: sanitizeText(name).slice(0, 16) || "小玩家",
      avatar: avatar && AVATARS.includes(avatar) ? avatar : AVATARS[Math.floor(Math.random() * AVATARS.length)],
      role: "player",
      status: "active",
      note: "自动建档玩家",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await this.store.saveUser(user);
    return user;
  }

  async listOpenRooms(): Promise<RoomSnapshot[]> {
    const config = await this.store.getConfig();
    const stickers = await this.store.listStickers();
    const rooms = activeRooms(await this.store.listRooms());
    return rooms.map((r) => buildRoomSnapshot(r, null, config, stickers));
  }

  async createRoom(input: {
    type: RoomType;
    password?: string | null;
    clientId: string;
    name: string;
    avatar?: string;
  }): Promise<PersonalSnapshot> {
    const user = await this.ensurePlayer(input.clientId, input.name, input.avatar);
    if (input.type !== "normal" && input.type !== "party") throw new ServiceError("房间类型无效");
    const config = await this.store.getConfig();
    if (!config.allowNewRooms) throw new ServiceError("管理员已暂停创建新房间", "ROOMS_PAUSED", 403);

    return this.store.withLock("create_room", async () => {
      const rooms = activeRooms(await this.store.listRooms());
      if (rooms.length >= config.maxTables) {
        throw new ServiceError(`当前在线桌数已达上限（${config.maxTables} 桌），请稍后再试`, "TABLE_LIMIT", 403);
      }
      const codes = new Set(rooms.map((r) => r.code));
      let code = randomCode();
      for (let i = 0; i < 20 && codes.has(code); i++) code = randomCode();
      if (codes.has(code)) throw new ServiceError("房间码生成失败，请重试");

      const now = Date.now();
      const room: Room = {
        code,
        type: input.type,
        passwordHash: input.password ? hashPassword(input.password) : null,
        hostId: user.id,
        status: "waiting",
        phase: "idle",
        players: [{
          id: user.id, name: user.nickname, avatar: user.avatar, seat: 0,
          hand: [], unoCalledAt: null, restrictedTurns: 0, score: 0, lastSeen: now,
        }],
        deck: [], discard: [], currentTurnIndex: 0, direction: 1, pendingColor: null,
        turnDeadlineMs: null, turnDurationSec: config.normalTurnSeconds, unoWindow: null,
        chat: [], kickedIds: [], mutedIds: [],
        createdAt: now, tableStartedAt: null,
        tableDurationMs: (input.type === "party" ? config.partyTableMinutes : config.defaultTableMinutes) * 60_000,
        lastActivityAt: now, version: 1,
      };
      await this.store.saveRoom(room);
      return buildRoomSnapshot(room, user.id, config, await this.store.listStickers());
    });
  }

  async joinRoom(code: string, password: string | null, clientId: string, name: string, avatar?: string): Promise<PersonalSnapshot> {
    const user = await this.ensurePlayer(clientId, name, avatar);
    const key = code.trim().toUpperCase();
    return this.store.withLock("room:" + key, async () => {
      const room = await this.store.getRoom(key);
      if (!room) throw new ServiceError("房间不存在或已解散", "ROOM_NOT_FOUND", 404);
      if (room.status === "finished") throw new ServiceError("该桌已结束", "ROOM_FINISHED");
      if (room.kickedIds.includes(user.id)) throw new ServiceError("你已被房主请出该房间", "KICKED", 403);
      const existing = room.players.find((p) => p.id === user.id);
      if (existing) {
        // 已在房内的玩家（如从大厅带密码进入后跳转牌桌）无需重复校验密码
        existing.lastSeen = Date.now();
        existing.name = user.nickname;
      } else {
        if (room.passwordHash && !verifyPassword(password ?? "", room.passwordHash)) {
          throw new ServiceError("房间密码不正确", "WRONG_PASSWORD", 403);
        }
        if (room.players.length >= ROOM_CAPACITY[room.type].max) throw new ServiceError("房间已满", "ROOM_FULL", 403);
        if (room.status === "playing") throw new ServiceError("牌局已开始，暂不支持中途加入", "GAME_STARTED", 403);
        room.players.push({
          id: user.id, name: user.nickname, avatar: user.avatar, seat: room.players.length,
          hand: [], unoCalledAt: null, restrictedTurns: 0, score: 0, lastSeen: Date.now(),
        });
        room.version += 1;
      }
      await this.store.saveRoom(room);
      return buildRoomSnapshot(room, user.id, await this.store.getConfig(), await this.store.listStickers());
    });
  }

  async getSnapshot(code: string, clientId: string | null): Promise<PersonalSnapshot> {
    const key = code.toUpperCase();
    const config = await this.store.getConfig();
    const stickers = await this.store.listStickers();
    return this.store.withLock("room:" + key, async () => {
      const room = await this.store.getRoom(key);
      if (!room) throw new ServiceError("房间不存在", "ROOM_NOT_FOUND", 404);
      if (clientId && room.kickedIds.includes(clientId)) {
        throw new ServiceError("你已被房主请出该房间", "KICKED", 403);
      }
      const res = applyTimeout(room, config, Date.now());
      if (res.room.version !== room.version) await this.store.saveRoom(res.room);
      return buildRoomSnapshot(res.room, clientId, config, stickers);
    });
  }

  async dispatchAction(code: string, clientId: string, action: GameAction): Promise<ActionResult> {
    const key = code.toUpperCase();
    const config = await this.store.getConfig();
    const stickers = await this.store.listStickers();
    return this.store.withLock("room:" + key, async () => {
      const room = await this.store.getRoom(key);
      if (!room) throw new ServiceError("房间不存在", "ROOM_NOT_FOUND", 404);
      const me = room.players.find((p) => p.id === clientId);
      if (!me) throw new ServiceError("你不在该房间内", "NOT_IN_ROOM", 403);
      const now = Date.now();
      const timed = applyTimeout(room, config, now);
      let current = timed.room;
      let events: GameEvent[] = timed.events;

      switch (action.type) {
        case "heartbeat": {
          me.lastSeen = now;
          if (timed.room.version !== room.version) await this.store.saveRoom(current);
          return { ok: true, version: current.version, events };
        }
        case "chat": {
          if (room.mutedIds.includes(clientId)) throw new ServiceError("你已被禁言", "MUTED", 403);
          if (me.lastChatAt && now - me.lastChatAt < config.chatCooldownMs) {
            throw new ServiceError("发言太快啦，稍等一下~", "RATE_LIMIT");
          }
          const content = sanitizeText(action.content);
          if (!content) throw new ServiceError("请输入发言内容");
          me.lastChatAt = now;
          current.chat.push({ id: nowId(), playerId: clientId, name: me.name, kind: "text", content, createdAt: now });
          current.chat = current.chat.slice(-100);
          current.version += 1;
          current.lastActivityAt = now;
          events.push({ type: "chat", message: `${me.name}: ${content}`, playerId: clientId, createdAt: now });
          break;
        }
        case "send_sticker": {
          // 表情包全服统一：只能使用管理员维护的启用表情，拒绝任何自定义内容
          const sticker = stickers.find((s) => s.id === action.stickerId && s.enabled);
          if (!sticker) throw new ServiceError("表情包不存在或已下架", "STICKER_NOT_FOUND");
          if (room.mutedIds.includes(clientId)) throw new ServiceError("你已被禁言", "MUTED", 403);
          current.chat.push({
            id: nowId(), playerId: clientId, name: me.name, kind: "sticker",
            content: sticker.name, stickerId: sticker.id, createdAt: now,
          });
          current.chat = current.chat.slice(-100);
          current.version += 1;
          current.lastActivityAt = now;
          events.push({ type: "sticker", message: `${me.name} 发送了 ${sticker.name}`, playerId: clientId, createdAt: now });
          break;
        }
        case "play_card": {
          const res = playCard(current, config, clientId, action.cardId, action.chosenColor, now);
          if (res.error) throw new ServiceError(res.error);
          current = res.room; events = res.events;
          break;
        }
        case "draw_card": {
          const res = drawCard(current, config, clientId, now);
          if (res.error) throw new ServiceError(res.error);
          current = res.room; events = res.events;
          break;
        }
        case "call_uno": {
          const res = callUno(current, config, clientId, now);
          if (res.error) throw new ServiceError(res.error);
          current = res.room; events = res.events;
          break;
        }
        case "challenge_uno": {
          const res = challengeUno(current, config, clientId, action.targetId, now);
          if (res.error) throw new ServiceError(res.error);
          current = res.room; events = res.events;
          break;
        }
        case "kick_player": {
          const res = kickPlayer(current, config, clientId, action.targetId, now);
          if (res.error) {
            const code = res.code ?? "FORBIDDEN";
            throw new ServiceError(res.error, code, code === "GAME_IN_PROGRESS" ? 409 : 403);
          }
          current = res.room; events = res.events;
          break;
        }
        case "start_game": {
          if (current.hostId !== clientId) throw new ServiceError("只有房主可以开始牌局", "FORBIDDEN", 403);
          const res = engineStartGame(current, config, now);
          if (res.error) throw new ServiceError(res.error);
          current = res.room; events = res.events;
          break;
        }
        case "change_password": {
          if (current.hostId !== clientId) throw new ServiceError("只有房主可以设置密码", "FORBIDDEN", 403);
          current.passwordHash = action.password ? hashPassword(action.password.slice(0, 32)) : null;
          current.version += 1;
          events.push({ type: "password", message: action.password ? "房主已设置房间密码" : "房主已取消房间密码", createdAt: now });
          break;
        }
        case "extend_table": {
          if (current.hostId !== clientId) throw new ServiceError("只有房主可以续桌", "FORBIDDEN", 403);
          const extra = Math.min(180, Math.max(5, Math.floor(action.extraMinutes)));
          if (current.status === "finished") {
            current.status = "playing";
            current.phase = "awaiting_play";
            current.tableStartedAt = now;
            current.tableDurationMs = extra * 60_000;
            advanceTurn(current, config, now, 0, events);
          } else {
            current.tableDurationMs += extra * 60_000;
          }
          current.version += 1;
          events.push({ type: "extend", message: `房主续桌 ${extra} 分钟`, createdAt: now });
          break;
        }
      }
      current.lastActivityAt = now;
      await this.store.saveRoom(current);
      await this.store.publish("room:" + key, { version: current.version, events });
      return { ok: true, version: current.version, events };
    });
  }

  async leaveRoom(code: string, clientId: string): Promise<void> {
    const key = code.toUpperCase();
    const config = await this.store.getConfig();
    await this.store.withLock("room:" + key, async () => {
      const room = await this.store.getRoom(key);
      if (!room) return;
      const target = room.players.find((p) => p.id === clientId);
      if (!target) return;
      const targetIdx = room.players.findIndex((p) => p.id === clientId);
      room.players = room.players.filter((p) => p.id !== clientId);
      if (targetIdx < room.currentTurnIndex) room.currentTurnIndex -= 1;
      else if (targetIdx === room.currentTurnIndex && room.currentTurnIndex >= room.players.length) room.currentTurnIndex = 0;
      if (room.unoWindow?.playerId === clientId) room.unoWindow = null;
      if (room.hostId === clientId) room.hostId = room.players[0]?.id ?? "";
      if (room.players.length < ROOM_CAPACITY[room.type].min && room.status === "playing") {
        room.status = "finished";
        room.phase = "finished";
        room.turnDeadlineMs = null;
      } else if (room.status === "playing") {
        advanceTurn(room, config, Date.now(), 0);
      }
      if (room.players.length === 0) {
        await this.store.deleteRoom(key);
      } else {
        room.version += 1;
        await this.store.saveRoom(room);
      }
      await this.store.publish("room:" + key, { version: room.version, events: [{ type: "leave", message: `${target.name} 离开了房间`, createdAt: Date.now() }] });
    });
  }

  // ==================== 管理员服务 ====================

  async adminLogin(username: string, password: string, totp?: string): Promise<{ token: string; user: Omit<User, "passwordHash"> }> {
    const user = await this.store.findUserByUsername(username);
    if (!user || user.role !== "admin" || user.status !== "active" || !user.passwordHash) {
      throw new ServiceError("管理员账号或密码错误", "AUTH_FAILED", 401);
    }
    if (!verifyPassword(password, user.passwordHash)) throw new ServiceError("管理员账号或密码错误", "AUTH_FAILED", 401);
    if (!verifyTotp(getAdminTotpSecret(), totp ?? "")) throw new ServiceError("二次验证码错误", "TOTP_FAILED", 401);
    const secret = getSessionSecret();
    return { token: createSessionToken(user.id, secret), user: (({ passwordHash: _p, ...rest }) => rest)(user) };
  }

  async adminOverview() {
    const rooms = activeRooms(await this.store.listRooms());
    const users = await this.store.listUsers();
    const stickers = await this.store.listStickers();
    const config = await this.store.getConfig();
    const onlinePlayers = rooms.reduce((acc, r) => acc + r.players.length, 0);
    return {
      onlinePlayers,
      activeTables: rooms.length,
      maxTables: config.maxTables,
      totalUsers: users.length,
      bannedUsers: users.filter((u) => u.status === "banned").length,
      totalStickers: stickers.length,
      enabledStickers: stickers.filter((s) => s.enabled).length,
      playingTables: rooms.filter((r) => r.status === "playing").length,
      waitingTables: rooms.filter((r) => r.status === "waiting").length,
      config,
      serverNow: Date.now(),
    };
  }

  async adminListRooms(): Promise<RoomSnapshot[]> {
    const config = await this.store.getConfig();
    const stickers = await this.store.listStickers();
    const rooms = activeRooms(await this.store.listRooms());
    return rooms.map((r) => buildRoomSnapshot(r, null, config, stickers));
  }

  async adminDeleteRoom(code: string, adminName: string) {
    const key = code.toUpperCase();
    await this.store.withLock("room:" + key, async () => {
      const room = await this.store.getRoom(key);
      if (!room) throw new ServiceError("房间不存在", "ROOM_NOT_FOUND", 404);
      await this.store.deleteRoom(key);
      await this.store.publish("room:" + key, { version: -1, events: [{ type: "closed", message: "管理员已关闭本房间", createdAt: Date.now() }] });
      await this.audit(adminName, "close_room", key, "管理员强制解散房间");
    });
  }

  async adminListStickers() { return this.store.listStickers(); }

  async adminSaveSticker(input: Sticker, adminName: string) {
    const sticker: Sticker = {
      ...input,
      id: input.id || "st_" + nowId().slice(0, 8),
      name: String(input.name || "").trim().slice(0, 24),
      emoji: String(input.emoji || "").trim().slice(0, 16) || "✨",
      imageUrl: input.imageUrl?.trim() || undefined,
      sortOrder: Number.isFinite(input.sortOrder) ? Math.floor(input.sortOrder) : 99,
      enabled: input.enabled !== false,
      builtin: Boolean(input.builtin),
      createdAt: input.createdAt || Date.now(),
    };
    if (!sticker.name) throw new ServiceError("表情名称不能为空");
    if (sticker.imageUrl && !/^https?:\/\//i.test(sticker.imageUrl)) throw new ServiceError("图片地址必须为 http(s) 链接");
    await this.store.saveSticker(sticker);
    await this.audit(adminName, "save_sticker", sticker.id, `${sticker.name}（${sticker.enabled ? "启用" : "停用"}）`);
    return sticker;
  }

  async adminDeleteSticker(id: string, adminName: string) {
    await this.store.deleteSticker(id);
    await this.audit(adminName, "delete_sticker", id, "删除全服表情包");
  }

  async adminListUsers(): Promise<Array<Omit<User, "passwordHash">>> {
    const users = await this.store.listUsers();
    return users.map(({ passwordHash: _p, ...rest }) => rest);
  }

  async adminSaveUser(input: {
    id?: string; username?: string; nickname?: string; avatar?: string;
    role?: "player" | "admin"; status?: "active" | "banned"; note?: string;
    banReason?: string; password?: string;
  }, adminName: string): Promise<Omit<User, "passwordHash">> {
    const existing = input.id ? await this.store.getUser(input.id) : null;
    if (existing?.id === "admin-root" && (input.role && input.role !== "admin")) {
      throw new ServiceError("不能降级初始管理员", "FORBIDDEN", 403);
    }
    const username = String(input.username ?? existing?.username ?? "").trim();
    if (!username) throw new ServiceError("用户名不能为空");
    if (existing?.id !== "admin-root" && username === "admin") throw new ServiceError("admin 为保留用户名");
    const duplicate = await this.store.findUserByUsername(username);
    if (duplicate && duplicate.id !== existing?.id) throw new ServiceError("用户名已存在");

    const user: User = {
      id: existing?.id ?? "u_" + nowId().slice(0, 12),
      username,
      nickname: String(input.nickname ?? existing?.nickname ?? username).trim().slice(0, 16) || username,
      avatar: input.avatar && AVATARS.includes(input.avatar) ? input.avatar : existing?.avatar ?? "🌸",
      role: input.role ?? existing?.role ?? "player",
      status: input.status ?? existing?.status ?? "active",
      passwordHash: input.password ? hashPassword(input.password) : existing?.passwordHash,
      note: String(input.note ?? existing?.note ?? "").slice(0, 200),
      banReason: input.status === "banned" ? String(input.banReason ?? "违反社区规范").slice(0, 120) : undefined,
      createdAt: existing?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
    };
    await this.store.saveUser(user);
    await this.audit(adminName, "save_user", user.id, `${user.username}（${user.status === "banned" ? "封禁" : "正常"} / ${user.role}）`);
    const { passwordHash: _p, ...rest } = user;
    return rest;
  }

  async adminDeleteUser(id: string, adminName: string) {
    if (id === "admin-root") throw new ServiceError("不能删除初始管理员", "FORBIDDEN", 403);
    await this.store.deleteUser(id);
    await this.audit(adminName, "delete_user", id, "删除用户");
  }

  async adminUpdateConfig(input: Partial<SystemConfig>, adminName: string) {
    const current = await this.store.getConfig();
    const next = normalizeConfig({ ...current, ...input });
    await this.store.saveConfig(next);
    await this.audit(adminName, "update_config", "system", `最大桌数=${next.maxTables}, 出牌=${next.normalTurnSeconds}s/${next.restrictedTurnSeconds}s, UNO窗口=${next.unoWindowSeconds}s`);
    return next;
  }

  async adminListAudit(limit = 100) { return this.store.listAudit(limit); }
}
