import { NextResponse } from "next/server";
import { verifySessionToken } from "./auth";
import { ServiceError, UnoService } from "./service";
import { getSessionSecret } from "./env";
import { getStore } from "./store";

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
