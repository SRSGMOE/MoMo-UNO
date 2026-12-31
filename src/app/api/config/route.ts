import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { getStore } from "@/lib/store";

export async function GET() {
  try {
    const store = getStore();
    const [config, stickers] = await Promise.all([store.getConfig(), store.listStickers()]);
    return NextResponse.json({ config, stickers: stickers.filter((s) => s.enabled) });
  } catch (error) {
    return jsonError(error);
  }
}
