import { NextResponse } from "next/server";
import { getService, jsonError, resolvePlayerId } from "@/lib/api";

export async function GET() {
  try {
    const rooms = await getService().listOpenRooms();
    return NextResponse.json({ rooms });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const snap = await getService().createRoom({
      type: body.type,
      password: body.password || null,
      clientId: await resolvePlayerId(req),
      name: body.name || "小玩家",
      avatar: body.avatar,
    });
    return NextResponse.json({ room: snap }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
