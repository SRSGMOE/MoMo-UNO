import { NextResponse } from "next/server";
import { getService, jsonError, resolvePlayerId } from "@/lib/api";
import type { GameAction } from "@/lib/types";

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    const body = await req.json() as GameAction;
    if (!body || typeof body.type !== "string") {
      return NextResponse.json({ error: "无效动作" }, { status: 400 });
    }
    const result = await getService().dispatchAction(code, await resolvePlayerId(req), body);
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
