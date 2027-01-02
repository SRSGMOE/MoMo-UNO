import crypto from "crypto";
import { ROOM_CAPACITY, normalizeConfig } from "./config";
import { AVATARS, randomAvatar, randomEnglishNickname } from "./default-data";
import { hashPassword, sanitizeUser, verifyPassword, verifyTotp, createSessionToken } from "./auth";
import { getAdminTotpSecret, getSessionSecret } from "./env";
import {
  advanceTurn, applyTimeout, buildRoomSnapshot, callUno, challengeUno,
  dismissRoulette, drawCard, kickPlayer, playCard, reconcilePauseVoteOnLeave,
  requestPause, setReady, setTurnTimer, spinRoulette, startGame as engineStartGame,
  votePause,
} from "./engine";
import { getStore, type DataStore } from "./store";
import { getMailStatus, sendMail } from "./mailer";
import type {
  ActionResult, AuditLog, EmailCodePurpose, EmailVerification, GameAction, GameEvent,
  PersonalSnapshot, PublicUser, Room, RoomSnapshot, RoomType, Sticker, SystemConfig, User,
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

function isValidEmail(email: string): boolean {
  return email.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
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

  // ==================== 玩家账号（注册 / 登录 / 资料） ====================

  async register(input: {
    username: string;
    password: string;
    confirmPassword: string;
    email: string;
    nickname?: string;
    avatar?: string;
    emailCode?: string;
  }): Promise<PublicUser> {
    const config = await this.store.getConfig();
    if (!config.allowRegistration) {
      throw new ServiceError("尚未开放注册，请稍后再来", "REGISTRATION_CLOSED", 403);
    }
    const username = String(input.username ?? "").trim();
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      throw new ServiceError("账号需为 3~20 位字母、数字或下划线", "INVALID_USERNAME");
    }
    if (username.toLowerCase() === "admin") {
      throw new ServiceError("该账号为系统保留账号，请更换", "USERNAME_RESERVED");
    }
    const password = String(input.password ?? "");
    if (password.length < 6 || password.length > 64) {
      throw new ServiceError("密码长度需为 6~64 位", "INVALID_PASSWORD");
    }
    if (password !== String(input.confirmPassword ?? "")) {
      throw new ServiceError("两次输入的密码不一致", "PASSWORD_MISMATCH");
    }
    const email = String(input.email ?? "").trim();
    if (!isValidEmail(email)) {
      throw new ServiceError("请输入有效的邮箱地址", "INVALID_EMAIL");
    }
    let avatar = randomAvatar();
    if (input.avatar !== undefined && input.avatar !== null && input.avatar !== "") {
      if (!AVATARS.includes(input.avatar)) throw new ServiceError("请选择系统提供的头像", "INVALID_AVATAR");
      avatar = input.avatar;
    }
    const rawNickname = String(input.nickname ?? "").trim();
    const nickname = rawNickname ? sanitizeText(rawNickname).slice(0, 16) : randomEnglishNickname();
    if (!nickname) throw new ServiceError("昵称不能为空", "INVALID_NICKNAME");

    return this.store.withLock("register_user", async () => {
      const duplicate = await this.store.findUserByUsername(username);
      if (duplicate) throw new ServiceError("该账号已被注册", "USERNAME_TAKEN", 409);
      const users = await this.store.listUsers();
      if (users.some((u) => (u.email ?? "").trim().toLowerCase() === email.toLowerCase())) {
        throw new ServiceError("该邮箱已被注册，请更换邮箱或直接登录", "EMAIL_TAKEN", 409);
      }
      if (config.emailVerifyRegister) {
        await this.verifyEmailCode("register", email.toLowerCase(), String(input.emailCode ?? ""), true);
      }
      const now = Date.now();
      const user: User = {
        id: "u_" + nowId().slice(0, 12),
        username,
        nickname,
        avatar,
        email,
        role: "player",
        status: "active",
        passwordHash: hashPassword(password),
        note: "注册玩家",
        createdAt: now,
        updatedAt: now,
      };
      await this.store.saveUser(user);
      return sanitizeUser(user);
    });
  }

  /** 发送邮箱验证码（注册 / 找回密码），受后台邮箱验证配置与发送冷却约束 */
  async sendEmailCode(input: {
    purpose: EmailCodePurpose;
    email?: string;
    username?: string;
  }): Promise<{ ok: true; expiresInSeconds: number; cooldownSeconds: number; debugCode?: string }> {
    const config = await this.store.getConfig();
    const email = String(input.email ?? "").trim();
    if (!isValidEmail(email)) throw new ServiceError("请输入有效的邮箱地址", "INVALID_EMAIL");

    if (input.purpose === "register") {
      if (!config.allowRegistration) throw new ServiceError("尚未开放注册，请稍后再来", "REGISTRATION_CLOSED", 403);
      if (!config.emailVerifyRegister) throw new ServiceError("当前注册无需邮箱验证", "EMAIL_VERIFY_DISABLED");
      const users = await this.store.listUsers();
      if (users.some((u) => (u.email ?? "").trim().toLowerCase() === email.toLowerCase())) {
        throw new ServiceError("该邮箱已被注册，请更换邮箱或直接登录", "EMAIL_TAKEN", 409);
      }
      return this.issueEmailCode("register", email.toLowerCase(), email, config);
    }

    if (input.purpose === "reset") {
      if (!config.emailVerifyReset) throw new ServiceError("找回密码暂未开放，请联系管理员", "RESET_DISABLED", 403);
      const username = String(input.username ?? "").trim();
      const user = username ? await this.store.findUserByUsername(username) : null;
      if (!user || user.role !== "player" || user.status !== "active" || !user.email
        || user.email.trim().toLowerCase() !== email.toLowerCase()) {
        throw new ServiceError("账号与邮箱不匹配，请检查后重试", "ACCOUNT_EMAIL_MISMATCH");
      }
      return this.issueEmailCode("reset", user.id, user.email, config);
    }

    throw new ServiceError("验证码用途无效", "INVALID_PURPOSE");
  }

  private async issueEmailCode(
    purpose: EmailCodePurpose,
    target: string,
    email: string,
    config: SystemConfig,
  ): Promise<{ ok: true; expiresInSeconds: number; cooldownSeconds: number; debugCode?: string }> {
    const key = `${purpose}:${target}`;
    const now = Date.now();
    const existing = await this.store.getEmailCode(key);
    const cooldownMs = config.emailCodeCooldownSeconds * 1000;
    if (existing && now - existing.lastSentAt < cooldownMs) {
      const waitSeconds = Math.ceil((cooldownMs - (now - existing.lastSentAt)) / 1000);
      throw new ServiceError(`验证码发送太频繁，请 ${waitSeconds} 秒后再试`, "EMAIL_COOLDOWN", 429);
    }
    const mail = getMailStatus();
    if (!mail.configured && process.env.NODE_ENV === "production") {
      throw new ServiceError("邮件服务尚未配置，请联系管理员", "MAIL_NOT_CONFIGURED", 503);
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = now + config.emailCodeTtlSeconds * 1000;
    const minutes = Math.max(1, Math.round(config.emailCodeTtlSeconds / 60));
    const subject = purpose === "register" ? "MoMo UNO 注册验证码" : "MoMo UNO 找回密码验证码";
    const text = `你的验证码是 ${code}，${minutes} 分钟内有效。如非本人操作，请忽略本邮件。`;
    try {
      await sendMail({ to: email, subject, text });
    } catch (error) {
      console.error("[momo-uno] send verification mail failed:", error);
      throw new ServiceError("验证邮件发送失败，请稍后再试或联系管理员", "MAIL_SEND_FAILED", 502);
    }
    const record: EmailVerification = {
      code, purpose, target, createdAt: now, expiresAt, attempts: 0, lastSentAt: now,
    };
    await this.store.saveEmailCode(key, record);
    return {
      ok: true,
      expiresInSeconds: config.emailCodeTtlSeconds,
      cooldownSeconds: config.emailCodeCooldownSeconds,
      ...(mail.configured ? {} : { debugCode: code }),
    };
  }

  private async verifyEmailCode(
    purpose: EmailCodePurpose,
    target: string,
    code: string,
    consume: boolean,
  ): Promise<EmailVerification> {
    const key = `${purpose}:${target}`;
    const record = await this.store.getEmailCode(key);
    if (!record) throw new ServiceError("请先获取邮箱验证码", "EMAIL_CODE_REQUIRED");
    if (record.expiresAt <= Date.now()) {
      await this.store.deleteEmailCode(key);
      throw new ServiceError("邮箱验证码已过期，请重新获取", "EMAIL_CODE_EXPIRED");
    }
    if (record.attempts >= 5) {
      await this.store.deleteEmailCode(key);
      throw new ServiceError("验证码错误次数过多，请重新获取", "EMAIL_CODE_LOCKED", 429);
    }
    if (String(code ?? "").trim() !== record.code) {
      record.attempts += 1;
      await this.store.saveEmailCode(key, record);
      throw new ServiceError("邮箱验证码不正确", "EMAIL_CODE_INVALID");
    }
    if (consume) await this.store.deleteEmailCode(key);
    return record;
  }

  /** 通过绑定邮箱验证码重置密码 */
  async resetPassword(input: {
    username: string;
    email: string;
    code: string;
    password: string;
    confirmPassword: string;
  }): Promise<void> {
    const config = await this.store.getConfig();
    if (!config.emailVerifyReset) {
      throw new ServiceError("找回密码暂未开放，请联系管理员", "RESET_DISABLED", 403);
    }
    const password = String(input.password ?? "");
    if (password.length < 6 || password.length > 64) {
      throw new ServiceError("密码长度需为 6~64 位", "INVALID_PASSWORD");
    }
    if (password !== String(input.confirmPassword ?? "")) {
      throw new ServiceError("两次输入的密码不一致", "PASSWORD_MISMATCH");
    }
    return this.store.withLock("reset_password", async () => {
      const username = String(input.username ?? "").trim();
      const email = String(input.email ?? "").trim().toLowerCase();
      const user = username ? await this.store.findUserByUsername(username) : null;
      if (!user || user.role !== "player" || user.status !== "active" || !user.email
        || user.email.trim().toLowerCase() !== email) {
        throw new ServiceError("账号与邮箱不匹配，请检查后重试", "ACCOUNT_EMAIL_MISMATCH");
      }
      await this.verifyEmailCode("reset", user.id, String(input.code ?? ""), false);
      user.passwordHash = hashPassword(password);
      user.updatedAt = Date.now();
      await this.store.saveUser(user);
      await this.store.deleteEmailCode(`reset:${user.id}`);
    });
  }

  async playerLogin(username: string, password: string): Promise<PublicUser> {
    const user = await this.store.findUserByUsername(String(username ?? "").trim());
    if (!user || user.role !== "player" || !user.passwordHash || !verifyPassword(String(password ?? ""), user.passwordHash)) {
      throw new ServiceError("账号或密码错误", "AUTH_FAILED", 401);
    }
    if (user.status === "banned") {
      throw new ServiceError(`账号已被封禁：${user.banReason || "请联系管理员"}`, "USER_BANNED", 403);
    }
    return sanitizeUser(user);
  }

  async getPlayerProfile(userId: string): Promise<PublicUser | null> {
    const user = await this.store.getUser(userId);
    if (!user || user.role !== "player" || user.status !== "active") return null;
    return sanitizeUser(user);
  }

  async updatePlayerProfile(userId: string, input: { nickname?: string; avatar?: string }): Promise<PublicUser> {
    const existing = await this.store.getUser(userId);
    if (!existing || existing.role !== "player") throw new ServiceError("请先登录", "UNAUTHORIZED", 401);
    if (existing.status === "banned") {
      throw new ServiceError(`账号已被封禁：${existing.banReason || "请联系管理员"}`, "USER_BANNED", 403);
    }
    const next: User = { ...existing };
    if (input.nickname !== undefined) {
      const nickname = sanitizeText(String(input.nickname)).slice(0, 16);
      if (!nickname) throw new ServiceError("昵称不能为空", "INVALID_NICKNAME");
      next.nickname = nickname;
    }
    if (input.avatar !== undefined) {
      if (!AVATARS.includes(input.avatar)) throw new ServiceError("请选择系统提供的头像", "INVALID_AVATAR");
      next.avatar = input.avatar;
    }
    next.updatedAt = Date.now();
    await this.store.saveUser(next);
    return sanitizeUser(next);
  }

  /** 大厅状态栏：当前在线桌数与在线人数 */
  async getPublicStats(): Promise<{ onlineTables: number; onlinePlayers: number }> {
    const rooms = activeRooms(await this.store.listRooms());
    return {
      onlineTables: rooms.length,
      onlinePlayers: rooms.reduce((acc, r) => acc + r.players.length, 0),
    };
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
          hand: [], unoCalledAt: null, restrictedTurns: 0, score: 0, ready: false, lastSeen: now,
        }],
        deck: [], discard: [], currentTurnIndex: 0, direction: 1, pendingColor: null,
        turnDeadlineMs: null, turnDurationSec: config.normalTurnSeconds, unoWindow: null, roulette: null,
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
        existing.avatar = user.avatar;
      } else {
        if (room.passwordHash && !verifyPassword(password ?? "", room.passwordHash)) {
          throw new ServiceError("房间密码不正确", "WRONG_PASSWORD", 403);
        }
        if (room.players.length >= ROOM_CAPACITY[room.type].max) throw new ServiceError("房间已满", "ROOM_FULL", 403);
        if (room.status === "playing") throw new ServiceError("牌局已开始，暂不支持中途加入", "GAME_STARTED", 403);
        room.players.push({
          id: user.id, name: user.nickname, avatar: user.avatar, seat: room.players.length,
          hand: [], unoCalledAt: null, restrictedTurns: 0, score: 0, ready: false, lastSeen: Date.now(),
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
      if (res.room.version !== room.version) {
        if (res.events.length > 0) {
          const stamped = res.events.map((e) => ({ ...e, id: e.id ?? nowId() }));
          res.room.recentEvents = [...(res.room.recentEvents ?? []), ...stamped].slice(-40);
        }
        await this.store.saveRoom(res.room);
      }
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
      /** 给事件打上唯一 ID 并追加到房间事件流（供客户端去重与播放牌桌动画） */
      const recordEvents = (list: GameEvent[]): GameEvent[] => {
        if (list.length === 0) return list;
        const stamped = list.map((e) => (e.id ? e : { ...e, id: nowId() }));
        current.recentEvents = [...(current.recentEvents ?? []), ...stamped].slice(-40);
        return stamped;
      };

      switch (action.type) {
        case "heartbeat": {
          me.lastSeen = now;
          if (timed.room.version !== room.version) {
            events = recordEvents(events);
            await this.store.saveRoom(current);
          }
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
        case "spin_roulette": {
          const res = spinRoulette(current, config, clientId, now);
          if (res.error) throw new ServiceError(res.error);
          current = res.room; events = res.events;
          break;
        }
        case "dismiss_roulette": {
          const res = dismissRoulette(current, clientId, now);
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
        case "set_ready": {
          const res = setReady(current, clientId, Boolean(action.ready), now);
          if (res.error) throw new ServiceError(res.error);
          current = res.room; events = res.events;
          break;
        }
        case "request_pause": {
          const kind = action.kind === "resume" ? "resume" : "pause";
          const res = requestPause(current, clientId, kind, now);
          if (res.error) throw new ServiceError(res.error);
          current = res.room; events = res.events;
          break;
        }
        case "vote_pause": {
          const res = votePause(current, clientId, Boolean(action.approve), now);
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
      events = recordEvents(events);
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
      const now = Date.now();
      const wasPlaying = room.status === "playing";
      const targetIdx = room.players.findIndex((p) => p.id === clientId);
      const wasCurrent = targetIdx === room.currentTurnIndex;
      const events: GameEvent[] = [];

      // 清除该玩家的座位与手牌，其余玩家继续游戏
      room.players = room.players.filter((p) => p.id !== clientId);
      if (room.players.length === 0) {
        await this.store.deleteRoom(key);
        return;
      }
      if (targetIdx < room.currentTurnIndex) room.currentTurnIndex -= 1;
      if (room.currentTurnIndex >= room.players.length) room.currentTurnIndex = 0;
      if (room.hostId === clientId) room.hostId = room.players[0]?.id ?? "";

      if (wasPlaying) {
        if (room.roulette?.playerId === clientId) room.roulette = null;
        let needFreshTurn = false;
        if (room.unoWindow && (room.unoWindow.playerId === clientId || room.unoWindow.judgeId === clientId)) {
          room.unoWindow = null;
          if (room.phase === "uno_window") needFreshTurn = true;
        }
        if (wasCurrent) {
          // 当前回合玩家离开：回合交给下一位，并清掉依赖其操作的临时状态
          room.unoWindow = null;
          room.roulette = null;
          room.phase = "awaiting_play";
          needFreshTurn = true;
        }
        if (needFreshTurn) {
          room.phase = "awaiting_play";
          setTurnTimer(room, config, now, now);
          const nextP = room.players[room.currentTurnIndex];
          if (nextP) {
            events.push({ type: "turn", message: `轮到 ${nextP.name} 出牌`, playerId: nextP.id, createdAt: now });
          }
        }
        reconcilePauseVoteOnLeave(room, clientId, now, events);
        events.push({
          type: "player_left",
          message: `${target.name} 退出了房间`,
          playerId: clientId,
          createdAt: now,
        });
      } else {
        events.push({
          type: "player_left",
          message: `${target.name} 退出了房间`,
          playerId: clientId,
          createdAt: now,
        });
      }

      const stamped = events.map((e) => ({ ...e, id: e.id ?? nowId() }));
      room.recentEvents = [...(room.recentEvents ?? []), ...stamped].slice(-40);
      room.version += 1;
      room.lastActivityAt = now;
      await this.store.saveRoom(room);
      await this.store.publish("room:" + key, { version: room.version, events: stamped });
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
    id?: string; username?: string; nickname?: string; avatar?: string; email?: string;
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
      avatar: input.avatar && AVATARS.includes(input.avatar) ? input.avatar : existing?.avatar ?? AVATARS[0],
      email: input.email !== undefined ? String(input.email).trim().slice(0, 120) || undefined : existing?.email,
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
    await this.audit(
      adminName, "update_config", "system",
      `最大桌数=${next.maxTables}, 出牌=${next.normalTurnSeconds}s/${next.restrictedTurnSeconds}s, UNO窗口=${next.unoWindowSeconds}s, 开放注册=${next.allowRegistration ? "是" : "否"}, 注册邮箱验证=${next.emailVerifyRegister ? "开" : "关"}, 找回密码邮箱验证=${next.emailVerifyReset ? "开" : "关"}`,
    );
    return next;
  }

  async adminListAudit(limit = 100) { return this.store.listAudit(limit); }
}
