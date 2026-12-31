import { NextResponse } from "next/server";
import { applyTimeout } from "@/lib/engine";
import { getCronSecret } from "@/lib/env";
import { getStore } from "@/lib/store";

export async function GET(req: Request) {
  const secret = getCronSecret();
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const store = getStore();
  const config = await store.getConfig();
  const rooms = await store.listRooms();
  const now = Date.now();
  let expired = 0;
  let settled = 0;

  for (const room of rooms) {
    if (now - room.lastActivityAt > 6 * 3600_000) {
      await store.deleteRoom(room.code);
      expired++;
      continue;
    }
    const res = applyTimeout(room, config, now);
    if (res.room.version !== room.version) {
      if (res.events.length > 0) {
        const stamped = res.events.map((e) => ({ ...e, id: e.id ?? crypto.randomUUID() }));
        res.room.recentEvents = [...(res.room.recentEvents ?? []), ...stamped].slice(-40);
      }
      await store.saveRoom(res.room);
      await store.publish("room:" + room.code, { version: res.room.version, events: res.events });
      settled++;
    }
  }
  return NextResponse.json({ ok: true, checked: rooms.length, expired, settled, serverNow: now });
}
