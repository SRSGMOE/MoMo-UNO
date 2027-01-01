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
