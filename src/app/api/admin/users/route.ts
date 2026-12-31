import { NextResponse } from "next/server";
import { getService, jsonError, requireAdmin } from "@/lib/api";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    return NextResponse.json({ users: await getService().adminListUsers() });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: Request) {
  try {
    const adminName = await requireAdmin(req);
    const user = await getService().adminSaveUser(await req.json(), adminName);
    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(req: Request) {
  try {
    const adminName = await requireAdmin(req);
    const user = await getService().adminSaveUser(await req.json(), adminName);
    return NextResponse.json({ user });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(req: Request) {
  try {
    const adminName = await requireAdmin(req);
    const id = new URL(req.url).searchParams.get("id") || "";
    await getService().adminDeleteUser(id, adminName);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
