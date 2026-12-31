import { NextResponse } from "next/server";
import { getPlayerSessionId, getService, jsonError } from "@/lib/api";
import { ServiceError } from "@/lib/service";

export async function PUT(req: Request) {
  try {
    const sessionId = getPlayerSessionId(req);
    if (!sessionId) throw new ServiceError("请先登录", "UNAUTHORIZED", 401);
    const body = await req.json();
    const user = await getService().updatePlayerProfile(sessionId, {
      nickname: body.nickname === undefined || body.nickname === null ? undefined : String(body.nickname),
      avatar: body.avatar === undefined || body.avatar === null ? undefined : String(body.avatar),
    });
    return NextResponse.json({ user });
  } catch (error) {
    return jsonError(error);
  }
}
