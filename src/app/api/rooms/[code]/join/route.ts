import { NextResponse } from "next/server";
import { getService, jsonError, resolvePlayerId } from "@/lib/api";

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    const body = await req.json();
    const snap = await getService().joinRoom(code, body.password || null, await resolvePlayerId(req), body.name || "小玩家", body.avatar);
    return NextResponse.json({ room: snap });
  } catch (error) {
    return jsonError(error);
  }
}
