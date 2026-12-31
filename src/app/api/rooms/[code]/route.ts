import { NextResponse } from "next/server";
import { getService, jsonError, resolvePlayerIdOptional } from "@/lib/api";
import { ServiceError } from "@/lib/service";

export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    const clientId = await resolvePlayerIdOptional(req);
    const snap = await getService().getSnapshot(code, clientId);
    return NextResponse.json({ room: snap });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    const clientId = await resolvePlayerIdOptional(req);
    if (!clientId) throw new ServiceError("缺少玩家身份标识，请刷新页面重试", "NO_CLIENT_ID", 400);
    await getService().leaveRoom(code, clientId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
