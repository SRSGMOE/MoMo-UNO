import { describe, expect, it } from "vitest";
import { defaultStickers, migrateDefaultStickers } from "@/lib/default-data";
import { MemoryStore } from "@/lib/store";
import type { Sticker } from "@/lib/types";

const NAMES = ["生气", "大笑", "尴尬", "大哭", "惊讶", "喜爱", "握手", "点赞", "比耶", "鼓掌", "拜托", "OK"];
const EMOJIS = ["😠", "😂", "😅", "😭", "😲", "🥰", "🤝", "👍", "✌️", "👏", "🙏", "👌"];

function legacySticker(overrides: Partial<Sticker> & Pick<Sticker, "id" | "name">): Sticker {
  return {
    emoji: overrides.name,
    category: "reaction",
    bgColor: "#FFFFFF",
    sortOrder: 0,
    enabled: true,
    builtin: true,
    createdAt: 1,
    ...overrides,
  };
}

describe("内置表情目录迁移", () => {
  it("默认 12 个 Emoji 按指定顺序排列", () => {
    const list = defaultStickers(1);
    expect(list).toHaveLength(12);
    expect(list.map((s) => s.name)).toEqual(NAMES);
    expect(list.map((s) => s.emoji)).toEqual(EMOJIS);
    expect(list.every((s) => s.enabled && s.builtin && !s.imageUrl)).toBe(true);
  });

  it("旧版内置表情被新版 12 个替换，管理员自定义表情保留并排在后面", () => {
    const legacy: Sticker[] = [
      legacySticker({ id: "uno-call", name: "UNO!", sortOrder: 0, category: "uno" }),
      legacySticker({ id: "nice", name: "好耶✨", sortOrder: 3 }),
      legacySticker({ id: "custom-1", name: "自定义", emoji: "🐶", sortOrder: 20, enabled: false, builtin: false }),
    ];
    const migrated = migrateDefaultStickers(legacy, 2);
    expect(migrated).toHaveLength(13);
    expect(migrated.slice(0, 12).map((s) => s.name)).toEqual(NAMES);
    expect(migrated.slice(0, 12).map((s) => s.emoji)).toEqual(EMOJIS);
    expect(migrated.some((s) => s.id === "uno-call" || s.id === "nice")).toBe(false);
    expect(migrated.find((s) => s.id === "custom-1")).toMatchObject({
      emoji: "🐶",
      enabled: false,
      builtin: false,
      sortOrder: 12,
    });
  });

  it("存储里的旧内置表情在读取时自动迁移，之后管理员的启停修改不会被再次覆盖", async () => {
    const store = new MemoryStore();
    const internals = store as unknown as { stickers: Map<string, Sticker>; stickerCatalogVersion?: number };
    internals.stickers.clear();
    internals.stickers.set("uno-please", legacySticker({ id: "uno-please", name: "别加我🥺", sortOrder: 1, category: "uno" }));
    internals.stickers.set("custom", legacySticker({ id: "custom", name: "自定义", emoji: "🐶", sortOrder: 30, builtin: false }));
    internals.stickerCatalogVersion = 1; // 模拟旧版本存储里的目录

    const migrated = await store.listStickers();
    expect(migrated).toHaveLength(13);
    expect(migrated.some((s) => s.id === "uno-please")).toBe(false);
    expect(migrated.filter((s) => s.builtin).map((s) => s.emoji)).toEqual(EMOJIS);
    expect(migrated.find((s) => s.id === "custom")).toBeTruthy();

    const first = migrated[0];
    await store.saveSticker({ ...first, enabled: false });
    const again = await store.listStickers();
    expect(again).toHaveLength(13);
    expect(again.find((s) => s.id === first.id)?.enabled).toBe(false);
  });
});
