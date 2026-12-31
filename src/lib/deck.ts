import type { Card, CardColor, CardValue, RoomType } from "./types";
import { ROOM_CAPACITY } from "./config";

const COLOR_VALUES: CardValue[] = [
  "0",
  "1", "1", "2", "2", "3", "3", "4", "4", "5", "5",
  "6", "6", "7", "7", "8", "8", "9", "9",
  "skip", "skip", "reverse", "reverse", "draw2", "draw2",
  "roulette",
];

export function createSingleDeck(): Card[] {
  const colors: CardColor[] = ["red", "yellow", "blue", "green"];
  const cards: Card[] = [];
  for (const color of colors) {
    COLOR_VALUES.forEach((value, idx) => {
      cards.push({ id: `${color}-${value}-${idx}`, color, value });
    });
  }
  for (let i = 0; i < 4; i++) {
    cards.push({ id: `wild-${i}`, color: "wild", value: "wild" });
    cards.push({ id: `wild4-${i}`, color: "wild", value: "wild4" });
  }
  return cards;
}

export function createDeck(type: RoomType, rng: () => number = Math.random): Card[] {
  const decks = ROOM_CAPACITY[type].decks;
  const all: Card[] = [];
  for (let d = 0; d < decks; d++) {
    createSingleDeck().forEach((card) => all.push({ ...card, id: `d${d}-${card.id}` }));
  }
  return shuffle(all, rng);
}

export function shuffle<T>(items: T[], rng: () => number = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** 从牌堆抽 1 张；牌堆空时回收弃牌堆（保留顶牌）并重洗 */
export function drawFromDeck(deck: Card[], discard: Card[], rng: () => number = Math.random): { card: Card | null; deck: Card[]; discard: Card[] } {
  if (deck.length > 0) {
    const [card, ...rest] = deck;
    return { card, deck: rest, discard };
  }
  if (discard.length <= 1) {
    return { card: null, deck: [], discard };
  }
  const top = discard[discard.length - 1];
  const recycled = shuffle(discard.slice(0, -1), rng);
  const [card, ...rest] = recycled;
  return { card, deck: rest, discard: [top] };
}

/** 确保起始弃牌堆顶牌为普通数字牌，避免开局即 +4 或换色冲突 */
export function pickStartingCard(deck: Card[], discard: Card[]): { deck: Card[]; discard: Card[] } {
  let d = [...deck];
  let topIndex = d.findIndex((c) => c.color !== "wild" && /^[0-9]$/.test(c.value));
  if (topIndex === -1) topIndex = 0;
  const [top] = d.splice(topIndex, 1);
  return { deck: d, discard: [...discard, top] };
}
