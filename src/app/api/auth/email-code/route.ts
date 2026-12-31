import { NextResponse } from "next/server";
import { getService, jsonError } from "@/lib/api";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const purpose = body.purpose === "reset" ? "reset" : "register";
    const result = await getService().sendEmailCode({
      purpose,
      email: body.email === undefined || body.email === null ? "" : String(body.email),
      username: body.username === undefined || body.username === null ? undefined : String(body.username),
    });
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
