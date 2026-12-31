import { NextResponse } from "next/server";
import { getService, jsonError } from "@/lib/api";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    await getService().resetPassword({
      username: String(body.username ?? ""),
      email: String(body.email ?? ""),
      code: String(body.code ?? ""),
      password: String(body.password ?? ""),
      confirmPassword: String(body.confirmPassword ?? ""),
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
