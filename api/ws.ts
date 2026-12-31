import http from "http";
import { WebSocketServer, WebSocket } from "ws";
import { getStore } from "../src/lib/store";

interface SocketMeta {
  code: string;
  clientId: string;
  lastActive: number;
}

const server = http.createServer((_req, res) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ ok: true, endpoint: "momo-uno-ws" }));
});

const wss = new WebSocketServer({ server });
const socketsByRoom = new Map<string, Set<WebSocket>>();
const metaBySocket = new Map<WebSocket, SocketMeta>();

server.on("upgrade", async (req, socket, head) => {
  try {
    const url = new URL(req.url || "/", "http://localhost");
    const code = (url.searchParams.get("code") || "").toUpperCase();
    const clientId = url.searchParams.get("clientId") || "";
    if (!/^[A-Z0-9]{4,8}$/.test(code) || !/^[a-zA-Z0-9_-]{6,64}$/.test(clientId)) {
      socket.destroy();
      return;
    }
    const room = await getStore().getRoom(code);
    if (!room || !room.players.some((p) => p.id === clientId)) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
      const meta: SocketMeta = { code, clientId, lastActive: Date.now() };
      metaBySocket.set(ws, meta);
      if (!socketsByRoom.has(code)) socketsByRoom.set(code, new Set());
      socketsByRoom.get(code)!.add(ws);
      ws.send(JSON.stringify({ type: "ready", code, serverNow: Date.now() }));
    });
  } catch {
    socket.destroy();
  }
});

wss.on("connection", (ws) => {
  ws.on("message", async (data) => {
    const meta = metaBySocket.get(ws);
    if (!meta) return;
    meta.lastActive = Date.now();
    try {
      const msg = JSON.parse(String(data)) as { type?: string };
      if (msg.type === "ping") {
        ws.send(JSON.stringify({ type: "pong", serverNow: Date.now() }));
      }
    } catch { /* 忽略非法消息 */ }
  });
  ws.on("close", () => {
    const meta = metaBySocket.get(ws);
    if (!meta) return;
    socketsByRoom.get(meta.code)?.delete(ws);
    metaBySocket.delete(ws);
  });
  ws.on("error", () => { /* 由 close 统一清理 */ });
});

// 每个函数实例启动时订阅房间事件，实现跨实例扇出
const store = getStore();
void (async () => {
  try {
    await store.subscribeRooms((code, payload) => {
      const event = payload as { version: number; events?: unknown[] };
      const targets = socketsByRoom.get(code.toUpperCase());
      if (!targets) return;
      const message = JSON.stringify({ type: "sync", version: event.version, events: event.events ?? [], serverNow: Date.now() });
      targets.forEach((ws) => { if (ws.readyState === WebSocket.OPEN) ws.send(message); });
    });
  } catch { /* 订阅失败时客户端仍可轮询兜底 */ }
})();

// 空闲断连：防止 Hobby 预置内存额度被长期挂着的连接耗尽
const idleTimer = setInterval(async () => {
  const config = await getStore().getConfig();
  const now = Date.now();
  metaBySocket.forEach((meta, ws) => {
    if (now - meta.lastActive > config.wsIdleTimeoutMs) {
      ws.close(4001, "idle timeout");
    }
  });
}, 30_000);

server.on("close", () => clearInterval(idleTimer));

export default server;
