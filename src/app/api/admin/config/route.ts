import { NextResponse } from "next/server";
import { getService, jsonError, requireAdmin } from "@/lib/api";
import { getStore } from "@/lib/store";
import { getMailStatus } from "@/lib/mailer";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    return NextResponse.json({ config: await getStore().getConfig(), mail: getMailStatus() });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(req: Request) {
  try {
    const adminName = await requireAdmin(req);
    const config = await getService().adminUpdateConfig(await req.json(), adminName);
    return NextResponse.json({ config });
  } catch (error) {
    return jsonError(error);
  }
}
