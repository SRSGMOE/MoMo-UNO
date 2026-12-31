import type { Sticker, User } from "./types";

export const AVATARS = ["🌸", "🐰", "🐱", "🐻", "🦊", "🐼", "🍓", "🍡", "⭐", "🌈", "🍀", "🫧"];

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
  const defs: Array<[string, string, Sticker["category"], string]> = [
    ["uno-call", "UNO!", "uno", "#FF8FB1"],
    ["uno-please", "别加我🥺", "uno", "#FFE4EE"],
    ["uno-watch", "盯👀", "uno", "#FFF4D6"],
    ["nice", "好耶✨", "reaction", "#DFF8F1"],
    ["wow", "哇哦！", "reaction", "#E3F3FF"],
    ["cute", "贴贴♡", "reaction", "#FFE4EE"],
    ["laugh", "哈哈哈哈", "reaction", "#FFF4D6"],
    ["cry", "呜呜呜", "reaction", "#E3F3FF"],
    ["shock", "?!", "reaction", "#EFEBFF"],
    ["sleep", "困困💤", "reaction", "#EFEBFF"],
    ["heart", "爱心暴击", "reaction", "#FFE4EE"],
    ["clap", "鼓掌👏", "reaction", "#DFF8F1"],
    ["no-draw2", "拒绝+2", "taunt", "#FFE4EE"],
    ["sorry", "对不起啦", "taunt", "#FFF4D6"],
    ["judge", "审判！", "taunt", "#FFE4EE"],
    ["guilty", "抓到了！", "taunt", "#EFEBFF"],
    ["run", "溜了溜了", "taunt", "#E3F3FF"],
    ["retry", "再来一局", "party", "#DFF8F1"],
    ["gg", "辛苦啦", "party", "#E3F3FF"],
    ["hi", "Hello~", "party", "#FFF4D6"],
    ["party", "开party🎉", "party", "#FFE4EE"],
    ["coffee", "喝口茶☕", "party", "#FFF4D6"],
    ["star", "你最亮⭐", "party", "#EFEBFF"],
    ["momo", "MoMo~", "party", "#DFF8F1"],
  ];
  return defs.map(([id, name, category, bgColor], index) => ({
    id,
    name,
    emoji: name,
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
