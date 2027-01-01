import type { Sticker, User } from "./types";

/** 系统内置 12 个头像：虎 / 猫 / 狗 / 破壳小鸡 / 猴 / 猪 / 波板糖 / 汉堡 / 西瓜 / 草莓 / 小丑 / 魔鬼 */
export const AVATARS = ["🐯", "🐱", "🐶", "🐣", "🐵", "🐷", "🍭", "🍔", "🍉", "🍓", "🤡", "😈"];

/** 随机英文昵称素材：形容词 + 动物/意象，长度不超过 12 个字符 */
const NICKNAME_ADJECTIVES = ["Sunny", "Lucky", "Happy", "Momo", "Minty", "Cocoa", "Berry", "Luna", "Mochi", "Peachy", "Dreamy", "Sparkly"];
const NICKNAME_NOUNS = ["Bunny", "Kitty", "Bear", "Fox", "Panda", "Star", "Cloud", "Mochi", "Berry", "Bubble"];

export function randomEnglishNickname(): string {
  const adj = NICKNAME_ADJECTIVES[Math.floor(Math.random() * NICKNAME_ADJECTIVES.length)];
  const noun = NICKNAME_NOUNS[Math.floor(Math.random() * NICKNAME_NOUNS.length)];
  return `${adj}${noun}`.slice(0, 16);
}

export function randomAvatar(): string {
  return AVATARS[Math.floor(Math.random() * AVATARS.length)];
}

/** 内置表情目录版本：每次调整默认表情列表时递增，用于把已有存储里的旧内置表情迁移到新目录 */
export const STICKER_CATALOG_VERSION = 2;

export function defaultStickers(now = Date.now()): Sticker[] {
  // 默认 12 个 Emoji 表情（3 列 × 4 行）：生气/大笑/尴尬/大哭/惊讶/喜爱 · 握手/点赞/比耶/鼓掌/拜托/OK
  const defs: Array<[string, string, string, Sticker["category"], string]> = [
    ["angry", "生气", "😠", "reaction", "#FFE4E4"],
    ["laugh", "大笑", "😂", "reaction", "#FFF4D6"],
    ["awkward", "尴尬", "😅", "reaction", "#E3F3FF"],
    ["cry", "大哭", "😭", "reaction", "#E8F0FF"],
    ["surprised", "惊讶", "😲", "reaction", "#EFEBFF"],
    ["love", "喜爱", "🥰", "reaction", "#FFE4EE"],
    ["handshake", "握手", "🤝", "reaction", "#DFF8F1"],
    ["like", "点赞", "👍", "reaction", "#FFF4D6"],
    ["peace", "比耶", "✌️", "reaction", "#FFE8F0"],
    ["clap", "鼓掌", "👏", "reaction", "#DFF8F1"],
    ["please", "拜托", "🙏", "reaction", "#F1ECFF"],
    ["ok", "OK", "👌", "reaction", "#E3F3FF"],
  ];
  return defs.map(([id, name, emoji, category, bgColor], index) => ({
    id,
    name,
    emoji,
    category,
    bgColor,
    sortOrder: index,
    enabled: true,
    builtin: true,
    createdAt: now,
  }));
}

/**
 * 把存储里的旧版内置表情迁移到当前默认目录：
 * - 旧版内置表情（含被管理员改过名称/启停的旧内置项）统一替换为新版 12 个表情；
 * - 保留管理员自行新增的非内置表情，排在默认表情之后，原样保留启停与排序信息；
 * - 若自定义表情与新版默认 id 冲突则丢弃自定义项，避免出现重复 id。
 */
export function migrateDefaultStickers(existing: Sticker[], now = Date.now()): Sticker[] {
  const defaults = defaultStickers(now);
  const defaultIds = new Set(defaults.map((s) => s.id));
  const custom = (existing ?? [])
    .filter((s) => !s.builtin && !defaultIds.has(s.id))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((s, index) => ({ ...s, sortOrder: defaults.length + index }));
  return [...defaults, ...custom];
}

export function defaultAdmin(now = Date.now()): User {
  return {
    id: "admin-root",
    username: "admin",
    nickname: "MoMo 管理员",
    avatar: "🌸",
    role: "admin",
    status: "active",
    note: "系统初始管理员，请在部署后立即修改密码",
    createdAt: now,
    updatedAt: now,
  };
}
