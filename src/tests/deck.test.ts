import { describe, expect, it } from "vitest";
import { createDeck, createSingleDeck, drawFromDeck, pickStartingCard } from "@/lib/deck";

describe("牌堆", () => {
  it("单副牌恰为 112 张且包含 4 张万能牌、4 张万能+4 与 4 张俄罗斯转盘", () => {
    const deck = createSingleDeck();
    expect(deck).toHaveLength(112);
    expect(deck.filter((c) => c.value === "wild")).toHaveLength(4);
    expect(deck.filter((c) => c.value === "wild4")).toHaveLength(4);
    expect(deck.filter((c) => c.value === "roulette")).toHaveLength(4);
    expect(new Set(deck.map((c) => c.value === "roulette" ? c.color : "x")).size).toBe(5);
    expect(new Set(deck.map((c) => c.id)).size).toBe(112);
  });

  it("普通房 112 张，聚会房 224 张，卡牌 id 不重复", () => {
    const normal = createDeck("normal");
    const party = createDeck("party");
    expect(normal).toHaveLength(112);
    expect(party).toHaveLength(224);
    expect(new Set(party.map((c) => c.id)).size).toBe(224);
  });

  it("牌堆空时回收弃牌堆并保留顶牌", () => {
    const discard = [makeCardStub("red", "1"), makeCardStub("blue", "2"), makeCardStub("green", "3")];
    const res = drawFromDeck([], discard);
    expect(res.card).not.toBeNull();
    expect(res.discard).toHaveLength(1);
    expect(res.discard[0].value).toBe("3");
    expect(res.deck).toHaveLength(1);
  });

  it("起始牌必为数字牌，不会开局触发功能牌", () => {
    const deck = [makeCardStub("wild", "wild4"), makeCardStub("red", "skip"), makeCardStub("blue", "7")];
    const res = pickStartingCard(deck, []);
    expect(res.discard[0].value).toBe("7");
    expect(res.deck).toHaveLength(2);
  });
});

function makeCardStub(color: "red" | "blue" | "green" | "yellow" | "wild", value: string) {
  return { id: `${color}-${value}-${Math.random()}`, color, value } as never;
}
