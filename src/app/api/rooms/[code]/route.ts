import { NextResponse } from "next/server";
import { getClientId, getService, jsonError } from "@/lib/api";

export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    const clientId = req.headers.get("x-client-id") || null;
    const snap = await getService().getSnapshot(code, clientId);
    return NextResponse.json({ room: snap });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    await getService().leaveRoom(code, getClientId(req));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
