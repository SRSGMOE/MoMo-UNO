import { NextResponse } from "next/server";
import { getService, jsonError, requireAdmin } from "@/lib/api";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    return NextResponse.json({ rooms: await getService().adminListRooms() });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(req: Request) {
  try {
    const adminName = await requireAdmin(req);
    const code = new URL(req.url).searchParams.get("code") || "";
    await getService().adminDeleteRoom(code, adminName);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
