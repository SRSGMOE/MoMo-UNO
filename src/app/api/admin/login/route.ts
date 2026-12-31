import { NextResponse } from "next/server";
import { getService, jsonError } from "@/lib/api";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const result = await getService().adminLogin(String(body.username || ""), String(body.password || ""), body.totp);
    const res = NextResponse.json({ ok: true, user: result.user });
    res.cookies.set("momo_admin", result.token, {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 12 * 3600,
    });
    return res;
  } catch (error) {
    return jsonError(error);
  }
}
