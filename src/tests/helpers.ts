import { DEFAULT_CONFIG } from "@/lib/config";
import type { Card, CardColor, CardValue, Player, Room, RoomStatus, RoomType } from "@/lib/types";

export function makeCard(color: CardColor, value: CardValue, id?: string): Card {
  return { id: id || `${color}-${value}-${Math.random().toString(36).slice(2, 8)}`, color, value };
}

export function makePlayer(id: string, name = id, hand: Card[] = []): Player {
  return {
    id, name, avatar: "🌸", seat: 0, hand,
    unoCalledAt: null, restrictedTurns: 0, score: 0, ready: true, lastSeen: 0,
  };
}

function stubDeck(): Card[] {
  const colors: CardColor[] = ["red", "yellow", "blue", "green"];
  const cards: Card[] = [];
  for (let i = 0; i < 32; i++) {
    cards.push(makeCard(colors[i % 4], String((i % 9) + 1) as CardValue, `stub-${i}`));
  }
  return cards;
}

export function makeRoom(opts: {
  type?: RoomType;
  status?: RoomStatus;
  players?: Player[];
  now?: number;
  config?: typeof DEFAULT_CONFIG;
} = {}): Room {
  const now = opts.now ?? 1_000_000;
  const config = opts.config ?? DEFAULT_CONFIG;
  const players = opts.players ?? ["p1", "p2", "p3", "p4"].map((id, i) =>
    makePlayer(id, id, [makeCard("yellow", "9", `init-${id}`)]),
  );
  return {
    code: "TEST01",
    type: opts.type ?? "normal",
    passwordHash: null,
    hostId: players[0]?.id ?? "p1",
    status: opts.status ?? "playing",
    phase: opts.status === "waiting" ? "idle" : "awaiting_play",
    players,
    deck: stubDeck(),
    discard: [makeCard("red", "5", "top")],
    currentTurnIndex: 0,
    direction: 1,
    pendingColor: null,
    turnDeadlineMs: opts.status === "waiting" ? null : now + config.normalTurnSeconds * 1000,
    turnStartsAt: opts.status === "waiting" ? null : now,
    turnDurationSec: config.normalTurnSeconds,
    unoWindow: null,
    paused: false,
    pausedAt: null,
    pauseVote: null,
    pauseUsedIds: [],
    roulette: null,
    chat: [],
    kickedIds: [],
    mutedIds: [],
    createdAt: now - 1000,
    tableStartedAt: opts.status === "waiting" ? null : now,
    tableDurationMs: 60 * 60_000,
    lastActivityAt: now,
    version: 1,
  };
}
