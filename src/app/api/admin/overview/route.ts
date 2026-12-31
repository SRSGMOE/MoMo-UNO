import { NextResponse } from "next/server";
import { getService, jsonError, requireAdmin } from "@/lib/api";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    return NextResponse.json(await getService().adminOverview());
  } catch (error) {
    return jsonError(error);
  }
}
