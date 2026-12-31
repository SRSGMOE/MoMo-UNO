import { NextResponse } from "next/server";
import { getService, jsonError, setPlayerCookie } from "@/lib/api";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const user = await getService().playerLogin(String(body.username ?? ""), String(body.password ?? ""));
    const res = NextResponse.json({ user });
    setPlayerCookie(res, user.id);
    return res;
  } catch (error) {
    return jsonError(error);
  }
}
