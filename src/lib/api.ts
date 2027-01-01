import { NextResponse } from "next/server";
import { createSessionToken, verifySessionToken } from "./auth";
import { ServiceError, UnoService } from "./service";
import { getSessionSecret } from "./env";
import { getStore } from "./store";

export const PLAYER_COOKIE = "momo_player";
const PLAYER_SESSION_SECONDS = 30 * 24 * 3600;

export function jsonError(error: unknown) {
  if (error instanceof ServiceError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  }
  console.error("[momo-uno] unexpected error:", error);
  return NextResponse.json({ error: "服务器开小差了，请稍后再试", code: "INTERNAL" }, { status: 500 });
}

export function getClientId(req: Request): string {
  const header = req.headers.get("x-client-id");
  if (header && /^[a-zA-Z0-9_-]{6,64}$/.test(header)) return header;
  const cookie = req.headers.get("cookie")?.match(/momo_client=([a-zA-Z0-9_-]{6,64})/)?.[1];
  if (cookie) return cookie;
  throw new ServiceError("缺少玩家身份标识，请刷新页面重试", "NO_CLIENT_ID", 400);
}

export function getService(): UnoService {
  return new UnoService(getStore());
}

/** 从 Cookie 中解析玩家账号会话（注册账号） */
export function getPlayerSessionId(req: Request): string | null {
  const token = req.headers.get("cookie")?.match(/momo_player=([^;]+)/)?.[1];
  const userId = verifySessionToken(token, getSessionSecret());
  return userId || null;
}

/**
 * 玩家身份解析：已登录注册账号优先使用账号 ID（与账号资料/封禁状态绑定），
 * 未登录时回退到浏览器本地生成并持久化的访客 ID。
 */
export async function resolvePlayerId(req: Request): Promise<string> {
  const sessionId = getPlayerSessionId(req);
  if (sessionId) {
    const user = await getStore().getUser(sessionId);
    if (user && user.role === "player") {
      if (user.status === "banned") {
        throw new ServiceError(`账号已被封禁：${user.banReason || "请联系管理员"}`, "USER_BANNED", 403);
      }
      return user.id;
    }
  }
  return getClientId(req);
}

/** 要求必须已登录注册账号（创建 / 加入房间等操作） */
export async function requirePlayerId(req: Request): Promise<string> {
  const sessionId = getPlayerSessionId(req);
  if (sessionId) {
    const user = await getStore().getUser(sessionId);
    if (user && user.role === "player") {
      if (user.status === "banned") {
        throw new ServiceError(`账号已被封禁：${user.banReason || "请联系管理员"}`, "USER_BANNED", 403);
      }
      return user.id;
    }
  }
  throw new ServiceError("请先登录账号", "LOGIN_REQUIRED", 401);
}

/** 与 resolvePlayerId 相同，但允许无身份（用于只读快照） */
export async function resolvePlayerIdOptional(req: Request): Promise<string | null> {
  const sessionId = getPlayerSessionId(req);
  if (sessionId) {
    const user = await getStore().getUser(sessionId);
    if (user && user.role === "player") return user.id;
  }
  const header = req.headers.get("x-client-id");
  if (header && /^[a-zA-Z0-9_-]{6,64}$/.test(header)) return header;
  return req.headers.get("cookie")?.match(/momo_client=([a-zA-Z0-9_-]{6,64})/)?.[1] ?? null;
}

export function setPlayerCookie(res: NextResponse, userId: string) {
  const token = createSessionToken(userId, getSessionSecret(), PLAYER_SESSION_SECONDS * 1000);
  res.cookies.set(PLAYER_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: PLAYER_SESSION_SECONDS,
  });
}

export function clearPlayerCookie(res: NextResponse) {
  res.cookies.set(PLAYER_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function requireAdmin(req: Request): Promise<string> {
  const token = req.headers.get("cookie")?.match(/momo_admin=([^;]+)/)?.[1];
  const adminId = verifySessionToken(token, getSessionSecret());
  if (!adminId) throw new ServiceError("请先登录管理员后台", "UNAUTHORIZED", 401);
  const user = await getStore().getUser(adminId);
  if (!user || user.role !== "admin" || user.status !== "active") {
    throw new ServiceError("管理员账号不可用", "UNAUTHORIZED", 401);
  }
  return user.nickname;
}
