"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Card, CardColor, GameEvent, PersonalSnapshot } from "@/lib/types";
import { COLOR_HEX } from "@/components/UnoCard";
import { FX_FLY_MS, FX_SHOWCASE_MS, buildFxBundles, colorText, isFxEvent, type FxBundle } from "./table-fx";

export interface EffectShowcase {
  key: string;
  card: Card;
  targetId: string;
}

export interface ExitNotice {
  key: string;
  text: string;
}

export type FxTone = "pink" | "gold" | "blue" | "grape" | "mint" | "ink";

export type FxVisual =
  | {
    id: string; type: "fly"; delay: number; duration: number;
    x: number; y: number; dx: number; dy: number; card: Card; spin: number;
  }
  | {
    id: string; type: "chip"; delay: number; duration: number;
    x: number; y: number; dx: number; dy: number; variant: number;
  }
  | {
    id: string; type: "confetti"; delay: number; duration: number;
    x: number; y: number; dx: number; dy: number; color: string; rot: number; shape: "rect" | "dot" | "star";
  }
  | {
    id: string; type: "float"; delay: number; duration: number;
    x: number; y: number; text: string; tone: FxTone; size: "sm" | "md" | "lg";
  }
  | { id: string; type: "splash"; delay: number; duration: number; x: number; y: number; color: CardColor }
  | { id: string; type: "ring"; delay: number; duration: number; x: number; y: number; color: string };

export interface FxBanner {
  key: string;
  text: string;
  tone: FxTone;
  delay: number;
  duration: number;
}

export type SeatFxKind = "skip" | "hit" | "uno" | "judge" | "winner";

export interface SeatEffect {
  id: string;
  kind: SeatFxKind;
  delay: number;
  duration: number;
  label?: string;
}

export interface BubbleItem {
  key: string;
  playerId: string;
  kind: "text" | "sticker";
  text: string;
  sticker?: { name: string; emoji: string; bgColor: string; imageUrl?: string };
}

function toneOfColor(color: CardColor): FxTone {
  switch (color) {
    case "red": return "pink";
    case "yellow": return "gold";
    case "blue": return "blue";
    case "green": return "mint";
    default: return "grape";
  }
}

/**
 * 牌桌动画调度：监听快照里的 recentEvents / chat，把新事件排成动画队列依次播放，
 * 并维护聊天气泡、表情包气泡、座位受击状态、弃牌堆延迟揭示等表现层状态。
 */
export function useTableFx({
  stageRef,
  snap,
}: {
  stageRef: RefObject<HTMLDivElement | null>;
  snap: PersonalSnapshot | null;
}) {
  const [fxList, setFxList] = useState<FxVisual[]>([]);
  const [banner, setBanner] = useState<FxBanner | null>(null);
  const [seatFx, setSeatFx] = useState<Record<string, SeatEffect[]>>({});
  const [bubbles, setBubbles] = useState<Record<string, BubbleItem>>({});
  /** undefined = 未持有新牌；null = 持有空弃牌堆；Card = 继续展示上一张顶牌 */
  const [heldTop, setHeldTop] = useState<Card | null | undefined>(undefined);
  const [dirFlip, setDirFlip] = useState(0);
  const [deckWiggle, setDeckWiggle] = useState(0);
  const [dealSignal, setDealSignal] = useState(0);
  const [showcase, setShowcase] = useState<EffectShowcase | null>(null);
  const [exitNotice, setExitNotice] = useState<ExitNotice | null>(null);

  const snapRef = useRef<PersonalSnapshot | null>(snap);
  const seqRef = useRef(0);
  const queueRef = useRef<FxBundle[]>([]);
  const playingRef = useRef(false);
  const displayedTopRef = useRef<Card | null>(null);
  const holdingRef = useRef(false);
  /** 弃牌堆当前展示的是由动画接管的顶牌（队列播完后再交还给最新快照） */
  const heldActiveRef = useRef(false);
  const baselineRef = useRef(false);
  const seenEventIdsRef = useRef<Set<string>>(new Set());
  const seenChatIdsRef = useRef<Set<string>>(new Set());
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bubbleTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const after = useCallback((ms: number, fn: () => void) => {
    const timer = setTimeout(() => {
      timersRef.current.delete(timer);
      fn();
    }, Math.max(0, ms));
    timersRef.current.add(timer);
    return timer;
  }, []);

  useEffect(() => () => {
    timersRef.current.forEach((timer) => clearTimeout(timer));
    timersRef.current.clear();
  }, []);

  const emit = useCallback((visuals: FxVisual[]) => {
    if (visuals.length === 0) return;
    setFxList((prev) => [...prev, ...visuals]);
    const ids = new Set(visuals.map((v) => v.id));
    const maxEnd = Math.max(...visuals.map((v) => v.delay + v.duration)) + 160;
    after(maxEnd, () => setFxList((prev) => prev.filter((v) => !ids.has(v.id))));
  }, [after]);

  const showBanner = useCallback((text: string, tone: FxTone, delay: number, duration: number) => {
    const key = `bn${++seqRef.current}`;
    setBanner({ key, text, tone, delay, duration });
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    const timer = setTimeout(() => {
      timersRef.current.delete(timer);
      setBanner((cur) => (cur?.key === key ? null : cur));
    }, delay + duration + 140);
    bannerTimerRef.current = timer;
    timersRef.current.add(timer);
  }, []);

  const seatEffect = useCallback((playerId: string, kind: SeatFxKind, delay: number, duration: number, label?: string) => {
    const id = `sf${++seqRef.current}`;
    const entry: SeatEffect = { id, kind, delay, duration, label };
    setSeatFx((prev) => ({ ...prev, [playerId]: [...(prev[playerId] ?? []), entry] }));
    after(delay + duration + 120, () => {
      setSeatFx((prev) => {
        const list = (prev[playerId] ?? []).filter((e) => e.id !== id);
        if (list.length === 0) {
          const next = { ...prev };
          delete next[playerId];
          return next;
        }
        return { ...prev, [playerId]: list };
      });
    });
  }, [after]);

  const pushBubble = useCallback((playerId: string, item: Omit<BubbleItem, "playerId" | "key">) => {
    if (!playerId) return;
    const key = `bb${++seqRef.current}`;
    setBubbles((prev) => ({ ...prev, [playerId]: { ...item, playerId, key } }));
    const previous = bubbleTimersRef.current[playerId];
    if (previous) {
      clearTimeout(previous);
      timersRef.current.delete(previous);
    }
    // 发言气泡与表情气泡统一停留 6 秒
    const ttl = 6000;
    const timer = setTimeout(() => {
      timersRef.current.delete(timer);
      if (bubbleTimersRef.current[playerId] === timer) delete bubbleTimersRef.current[playerId];
      setBubbles((prev) => {
        if (prev[playerId]?.key !== key) return prev;
        const next = { ...prev };
        delete next[playerId];
        return next;
      });
    }, ttl);
    bubbleTimersRef.current[playerId] = timer;
    timersRef.current.add(timer);
  }, []);

  const runBundle = useCallback((bundle: FxBundle): number => {
    const s = snapRef.current;
    const stage = stageRef.current;
    if (!s || !stage) return 200;

    const sr = stage.getBoundingClientRect();
    const width = sr.width || 1;
    const height = sr.height || 1;
    const center = { x: width * 0.5, y: height * 0.47 };
    const rel = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left - sr.left + r.width / 2, y: r.top - sr.top + r.height / 2 };
    };
    const seatPos = (playerId?: string) => (playerId ? rel(stage.querySelector(`[data-fx-seat="${playerId}"]`)) : null)
      ?? { x: width * 0.5, y: height * 0.82 };
    const discardPos = rel(stage.querySelector('[data-fx-pile="discard"]')) ?? center;
    const deckPos = rel(stage.querySelector('[data-fx-pile="deck"]')) ?? { x: width * 0.42, y: height * 0.47 };
    const nameOf = (playerId?: string) => s.players.find((p) => p.id === playerId)?.name ?? "玩家";
    const nid = () => `fx${++seqRef.current}`;
    // 顶部座位的头像离台面顶边很近，飘字改放在头像下方，避免被特效层裁掉
    const floatAt = (pos: { x: number; y: number }) => (pos.y < height * 0.3
      ? { x: pos.x, y: pos.y + 52 }
      : { x: pos.x, y: pos.y - 38 });

    if (bundle.kind === "start") {
      setDealSignal((v) => v + 1);
      showBanner("牌局开始！", "mint", 80, 1100);
      return 680;
    }

    if (bundle.kind === "finish") {
      if (bundle.winnerId) seatEffect(bundle.winnerId, "winner", 0, 1900);
      const colors = [COLOR_HEX.red, COLOR_HEX.yellow, COLOR_HEX.blue, COLOR_HEX.green, "#A99BFF", "#FF8FB1"];
      const pieces: FxVisual[] = Array.from({ length: 22 }, (_, i) => ({
        id: nid(),
        type: "confetti",
        delay: 40 + (i % 6) * 70,
        duration: 1700 + (i % 5) * 180,
        x: width * (0.08 + ((i * 37) % 84) / 100),
        y: -10,
        dx: (((i * 53) % 90) - 45) * 1.7,
        dy: height * (0.62 + ((i * 17) % 34) / 100),
        color: colors[i % colors.length],
        rot: (i * 71) % 360,
        shape: i % 3 === 0 ? "rect" : i % 3 === 1 ? "dot" : "star",
      }));
      emit(pieces);
      showBanner(`🎉 ${nameOf(bundle.winnerId)} 获胜！`, "gold", 140, 1500);
      return 900;
    }

    if (bundle.kind === "draw") {
      const target = seatPos(bundle.playerId);
      const count = Math.max(1, bundle.amount);
      const shown = Math.min(count, 5);
      const visuals: FxVisual[] = [];
      for (let k = 0; k < shown; k++) {
        visuals.push({
          id: nid(), type: "chip", delay: 40 + k * 95, duration: 430,
          x: deckPos.x, y: deckPos.y, dx: target.x - deckPos.x, dy: target.y - deckPos.y, variant: k,
        });
      }
      const landAt = 40 + (shown - 1) * 95 + 390;
      seatEffect(bundle.playerId, "hit", landAt, 560);
      const fpos = floatAt(target);
      visuals.push({
        id: nid(), type: "float", delay: landAt, duration: 1000,
        x: fpos.x, y: fpos.y, text: `+${count}`, tone: bundle.timeout ? "gold" : "blue", size: "lg",
      });
      emit(visuals);
      setDeckWiggle((v) => v + 1);
      if (bundle.timeout) showBanner(`⏰ ${nameOf(bundle.playerId)} 超时 · 罚摸 ${count} 张`, "gold", 140, 1350);
      return 620 + shown * 80;
    }

    if (bundle.kind === "uno") {
      const pos = floatAt(seatPos(bundle.playerId));
      seatEffect(bundle.playerId, "uno", 0, 1350);
      emit([{
        id: nid(), type: "float", delay: 40, duration: 1100,
        x: pos.x, y: pos.y, text: "UNO!", tone: "pink", size: "lg",
      }]);
      return 700;
    }

    if (bundle.kind === "challenge") {
      const target = seatPos(bundle.penalizedId);
      const count = Math.max(0, bundle.amount);
      const shown = Math.min(count, 5);
      const visuals: FxVisual[] = [];
      for (let k = 0; k < shown; k++) {
        visuals.push({
          id: nid(), type: "chip", delay: 150 + k * 100, duration: 430,
          x: deckPos.x, y: deckPos.y, dx: target.x - deckPos.x, dy: target.y - deckPos.y, variant: k,
        });
      }
      const landAt = 150 + Math.max(0, shown - 1) * 100 + 390;
      if (bundle.penalizedId) seatEffect(bundle.penalizedId, "judge", 60, 1000);
      const fpos = floatAt(target);
      if (shown > 0) {
        if (bundle.penalizedId) seatEffect(bundle.penalizedId, "hit", landAt, 560);
        visuals.push({
          id: nid(), type: "float", delay: landAt, duration: 1000,
          x: fpos.x, y: fpos.y, text: `+${count}`, tone: "pink", size: "lg",
        });
      }
      emit(visuals);
      setDeckWiggle((v) => v + 1);
      showBanner(
        bundle.success
          ? `⚖️ 审判成功 · ${nameOf(bundle.penalizedId)} 罚摸 ${count} 张`
          : `⚖️ 审判失败 · ${nameOf(bundle.penalizedId)} 罚摸 ${count} 张`,
        bundle.success ? "grape" : "pink",
        110,
        1400,
      );
      return Math.max(820, landAt + 240);
    }

    if (bundle.kind === "roulette_result") {
      const target = seatPos(bundle.playerId);
      const count = Math.max(0, bundle.amount);
      const shown = Math.min(count, 5);
      const visuals: FxVisual[] = [];
      for (let k = 0; k < shown; k++) {
        visuals.push({
          id: nid(), type: "chip", delay: 80 + k * 95, duration: 430,
          x: deckPos.x, y: deckPos.y, dx: target.x - deckPos.x, dy: target.y - deckPos.y, variant: k,
        });
      }
      if (count > 0) {
        const landAt = 80 + (shown - 1) * 95 + 390;
        seatEffect(bundle.playerId, "hit", landAt, 600);
        const fpos = floatAt(target);
        visuals.push({
          id: nid(), type: "float", delay: landAt, duration: 1000,
          x: fpos.x, y: fpos.y, text: `+${count}`, tone: "pink", size: "lg",
        });
        setDeckWiggle((v) => v + 1);
        emit(visuals);
        showBanner(`🎰 命运转盘：${nameOf(bundle.playerId)} 被加 ${count} 张`, "pink", 120, 1500);
        return Math.max(720, landAt + 260);
      }
      showBanner(`🛡️ 命运转盘：${nameOf(bundle.playerId)} 安全！`, "mint", 120, 1500);
      return 620;
    }

    // ===== 出牌 =====
    const to = discardPos;
    const actor = seatPos(bundle.actorId);

    // 飞牌期间弃牌堆继续展示上一张顶牌；落牌瞬间展示这张牌并触发落地回弹。
    // 若队列里还有后续出牌，弃牌堆会继续停在这张牌上，等下一张飞牌落下再切换。
    holdingRef.current = true;
    heldActiveRef.current = true;
    setHeldTop(displayedTopRef.current ?? null);
    after(FX_FLY_MS, () => {
      holdingRef.current = false;
      displayedTopRef.current = bundle.card;
      setHeldTop(bundle.card);
    });

    const impact = FX_FLY_MS;
    const visuals: FxVisual[] = [];
    visuals.push({
      id: nid(), type: "fly", delay: 0, duration: impact,
      x: actor.x, y: actor.y, dx: to.x - actor.x, dy: to.y - actor.y,
      card: bundle.card, spin: bundle.actorId === s.myId ? 300 : -300,
    });
    visuals.push({
      id: nid(), type: "ring", delay: impact - 20, duration: 540,
      x: to.x, y: to.y, color: bundle.chosenColor ? COLOR_HEX[bundle.chosenColor] : COLOR_HEX[bundle.card.color],
    });

    const parts: string[] = [];
    let tone: FxTone = "pink";
    if (bundle.chosenColor) {
      tone = toneOfColor(bundle.chosenColor);
      parts.push(`指定${colorText(bundle.chosenColor)}`);
      visuals.push({
        id: nid(), type: "splash", delay: impact, duration: 920,
        x: to.x, y: to.y, color: bundle.chosenColor,
      });
    }
    if (bundle.effects.includes("reverse")) {
      after(impact, () => setDirFlip((v) => v + 1));
      parts.push("方向反转");
      if (!bundle.chosenColor) tone = "grape";
    }
    // 被使用功能牌的玩家：展示牌面 3 秒 + 淡出 2 秒（与服务端的 5 秒操作锁同步）
    if (bundle.targetId && (
      bundle.effects.includes("skip") || bundle.effects.includes("penalty_draw") || bundle.effects.includes("roulette")
    )) {
      const key = `sc${++seqRef.current}`;
      setShowcase({ key, card: { ...bundle.card }, targetId: bundle.targetId });
      after(FX_SHOWCASE_MS, () => setShowcase((cur) => (cur?.key === key ? null : cur)));
    }
    if (bundle.effects.includes("skip") || bundle.twoPlayerReverse) {
      // 2 人局跳过牌不再真正跳过对手，避免同一玩家连续出牌；仍展示功能牌给对手
      const twoPlayerSkip = bundle.effects.includes("skip") && s.playerCount === 2 && !bundle.twoPlayerReverse;
      if (!twoPlayerSkip) {
        const targetId = bundle.effects.includes("skip")
          ? bundle.targetId
          : s.players.find((p) => p.id !== bundle.actorId)?.id;
        if (targetId) {
          seatEffect(targetId, "skip", impact, 1000, "跳过!");
          parts.push(`${nameOf(targetId)} 被跳过`);
        } else {
          parts.push("跳过对手");
        }
      }
    }

    let beat = 820;
    if (bundle.effects.includes("penalty_draw")) {
      const amount = bundle.amount ?? (bundle.card.value === "wild4" ? 4 : 2);
      const target = seatPos(bundle.targetId);
      const shown = Math.min(amount, 6);
      for (let k = 0; k < shown; k++) {
        visuals.push({
          id: nid(), type: "chip", delay: impact + 70 + k * 105, duration: 430,
          x: to.x, y: to.y,
          dx: target.x - to.x + (k % 2 ? 9 : -9), dy: target.y - to.y, variant: k + 1,
        });
      }
      const landAt = impact + 70 + (shown - 1) * 105 + 390;
      if (bundle.targetId) seatEffect(bundle.targetId, "hit", landAt, 600);
      const fpos = floatAt(target);
      visuals.push({
        id: nid(), type: "float", delay: landAt, duration: 1000,
        x: fpos.x, y: fpos.y, text: `+${amount}`, tone: "pink", size: "lg",
      });
      parts.push(`${nameOf(bundle.targetId)} 被加 ${amount} 张`);
      if (!bundle.chosenColor) tone = "gold";
      beat = Math.max(840, landAt - 40 + 240);
    }

    if (parts.length > 0) showBanner(parts.join(" · "), tone, impact, 1400);
    emit(visuals);
    return beat;
  }, [after, emit, seatEffect, showBanner, stageRef]);

  const pumpRef = useRef<() => void>(() => {});
  const pump = useCallback(() => {
    if (playingRef.current) return;
    const next = queueRef.current.shift();
    if (!next) {
      // 队列播完：把弃牌堆交还给最新快照（通常与最后落下的牌相同，不会重复播放入场动画）
      if (heldActiveRef.current && !holdingRef.current) {
        heldActiveRef.current = false;
        displayedTopRef.current = snapRef.current?.topCard ?? null;
        setHeldTop(undefined);
      }
      return;
    }
    playingRef.current = true;
    const duration = runBundle(next);
    after(Math.max(260, duration), () => {
      playingRef.current = false;
      pumpRef.current();
    });
  }, [after, runBundle]);
  pumpRef.current = pump;

  useEffect(() => {
    snapRef.current = snap;
    if (!snap) return;

    const events = snap.recentEvents ?? [];
    if (!baselineRef.current) {
      // 首次进入房间：已有事件与聊天记录只建立已读基线，不重播动画
      baselineRef.current = true;
      for (const event of events) if (event.id) seenEventIdsRef.current.add(event.id);
      for (const message of snap.chat) seenChatIdsRef.current.add(message.id);
      displayedTopRef.current = snap.topCard ?? null;
      return;
    }

    // 用服务端时间来判定事件新旧，避免玩家设备时钟偏差导致动画被误判为“过时”
    const now = snap.serverNow ?? Date.now();
    const fresh: GameEvent[] = [];
    const freshLeave: GameEvent[] = [];
    for (const event of events) {
      const key = event.id ?? `${event.type}:${event.createdAt}`;
      if (seenEventIdsRef.current.has(key)) continue;
      seenEventIdsRef.current.add(key);
      // 断线重连后才收到、已经过时的旧事件不补播动画
      if (now - event.createdAt >= 8000) continue;
      if (event.type === "player_left") freshLeave.push(event);
      else if (isFxEvent(event)) fresh.push(event);
    }
    if (freshLeave.length > 0 && snap.status === "playing") {
      const latest = freshLeave[freshLeave.length - 1];
      const key = `ex${++seqRef.current}`;
      setExitNotice({ key, text: latest.message || "有玩家退出了房间" });
      after(3000, () => setExitNotice((cur) => (cur?.key === key ? null : cur)));
    }
    if (fresh.length > 0) {
      const bundles = buildFxBundles(fresh, { playerCount: snap.playerCount });
      if (bundles.length > 0) {
        queueRef.current.push(...bundles);
        pumpRef.current();
      }
    }
    if (!holdingRef.current && !playingRef.current && queueRef.current.length === 0) {
      displayedTopRef.current = snap.topCard ?? null;
    }

    const freshChat = snap.chat.filter((message) => !seenChatIdsRef.current.has(message.id));
    for (const message of freshChat) seenChatIdsRef.current.add(message.id);
    for (const message of freshChat.slice(-4)) {
      if (!message.playerId) continue;
      if (message.kind === "sticker") {
        const sticker = snap.stickers.find((item) => item.id === message.stickerId);
        if (sticker) {
          pushBubble(message.playerId, {
            kind: "sticker",
            text: sticker.name,
            sticker: { name: sticker.name, emoji: sticker.emoji, bgColor: sticker.bgColor, imageUrl: sticker.imageUrl },
          });
        } else {
          pushBubble(message.playerId, { kind: "text", text: `发送了 ${message.content}` });
        }
      } else {
        pushBubble(message.playerId, { kind: "text", text: message.content });
      }
    }
  }, [snap, pushBubble]);

  return {
    fxList,
    banner,
    seatFx,
    bubbles,
    heldTop,
    dirFlip,
    deckWiggle,
    dealSignal,
    showcase,
    exitNotice,
    pushBubble,
  };
}
