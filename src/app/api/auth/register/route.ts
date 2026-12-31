import { NextResponse } from "next/server";
import { getService, jsonError, setPlayerCookie } from "@/lib/api";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const user = await getService().register({
      username: String(body.username ?? ""),
      nickname: body.nickname === undefined || body.nickname === null ? undefined : String(body.nickname),
      avatar: body.avatar === undefined || body.avatar === null ? undefined : String(body.avatar),
      password: String(body.password ?? ""),
      confirmPassword: String(body.confirmPassword ?? ""),
      email: String(body.email ?? ""),
      emailCode: body.emailCode === undefined || body.emailCode === null ? undefined : String(body.emailCode),
    });
    const res = NextResponse.json({ user }, { status: 201 });
    setPlayerCookie(res, user.id);
    return res;
  } catch (error) {
    return jsonError(error);
  }
}
