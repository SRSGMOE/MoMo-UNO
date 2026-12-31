import { NextResponse } from "next/server";
import { getService, jsonError, requireAdmin } from "@/lib/api";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    return NextResponse.json({ stickers: await getService().adminListStickers() });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: Request) {
  try {
    const adminName = await requireAdmin(req);
    const sticker = await getService().adminSaveSticker(await req.json(), adminName);
    return NextResponse.json({ sticker }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(req: Request) {
  try {
    const adminName = await requireAdmin(req);
    const sticker = await getService().adminSaveSticker(await req.json(), adminName);
    return NextResponse.json({ sticker });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(req: Request) {
  try {
    const adminName = await requireAdmin(req);
    const id = new URL(req.url).searchParams.get("id") || "";
    await getService().adminDeleteSticker(id, adminName);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
