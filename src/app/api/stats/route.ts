import { NextResponse } from "next/server";
import { getService, jsonError } from "@/lib/api";

export async function GET() {
  try {
    return NextResponse.json(await getService().getPublicStats());
  } catch (error) {
    return jsonError(error);
  }
}
