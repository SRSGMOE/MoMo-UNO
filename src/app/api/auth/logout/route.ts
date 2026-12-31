import { NextResponse } from "next/server";
import { clearPlayerCookie } from "@/lib/api";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  clearPlayerCookie(res);
  return res;
}
