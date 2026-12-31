import { NextResponse } from "next/server";
import { getPlayerSessionId, getService, jsonError } from "@/lib/api";

export async function GET(req: Request) {
  try {
    const sessionId = getPlayerSessionId(req);
    const user = sessionId ? await getService().getPlayerProfile(sessionId) : null;
    return NextResponse.json({ user });
  } catch (error) {
    return jsonError(error);
  }
}
