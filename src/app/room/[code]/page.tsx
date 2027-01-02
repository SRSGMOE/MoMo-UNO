"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import {
  BookOpen, Copy, History, Link2, LogOut, MessageCircle, Pause, Play, ShieldAlert, SkipForward, Smile, UserX,
} from "lucide-react";
import { Mascot } from "@/components/Mascot";
import { COLOR_HEX, UnoCard } from "@/components/UnoCard";
import { ChatDock } from "@/components/room/ChatDock";
import { HandZone } from "@/components/room/HandZone";
import { MatchHistoryModal } from "@/components/room/MatchHistoryModal";
import { PasswordModal } from "@/components/room/PasswordModal";
import { RouletteWheel } from "@/components/room/RouletteWheel";
import { RulesModal } from "@/components/room/RulesModal";
import { TableStage } from "@/components/room/TableStage";
import { cardFullLabel, colorText } from "@/components/room/table-fx";
import { useTableFx } from "@/components/room/useTableFx";
import { apiFetch, ApiError, getClientId, getProfile, wsUrl } from "@/lib/client";
import { canPlay } from "@/lib/engine";
import type { CardColor, GameAction, PersonalSnapshot } from "@/lib/types";

const COLORS: CardColor[] = ["red", "yellow", "blue", "green"];

/** 闹钟图标：ringing 时通过 CSS 抖动，表示正在倒计时 */
function AlarmClock({ ringing }: { ringing: boolean }) {
  return (
    <svg viewBox="0 0 32 32" className={clsx("alarm-svg", ringing && "is-ringing")} aria-hidden="true">
      <circle cx="6.6" cy="6.4" r="4" fill="#FF8FB1" stroke="#4A3F5C" strokeWidth="2.2" />
      <circle cx="25.4" cy="6.4" r="4" fill="#FF8FB1" stroke="#4A3F5C" strokeWidth="2.2" />
      <path d="M12.8 24.6 L10 29.2 M19.2 24.6 L22 29.2" stroke="#4A3F5C" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="16" cy="17" r="11" fill="#FFFDF6" stroke="#4A3F5C" strokeWidth="2.4" />
      <path d="M16 11.2 V17 L20.2 18.8" fill="none" stroke="#FF6B9A" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="16" cy="17" r="1.6" fill="#4A3F5C" />
    </svg>
  );
}

export default function RoomPage({ params }: { params: Promise<{ code: string }> }) {
  const [code, setCode] = useState("");
  const [snap, setSnap] = useState<PersonalSnapshot | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [clockOffset, setClockOffset] = useState(0);
  const [tick, setTick] = useState(() => Date.now());
  const [wsState, setWsState] = useState<"connecting" | "online" | "polling">("connecting");
  const [kickTarget, setKickTarget] = useState<{ id: string; name: string; avatar: string } | null>(null);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [pendingWild, setPendingWild] = useState<string | null>(null);
  const [dock, setDock] = useState<"none" | "chat" | "stickers">("none");
  const [rulesOpen, setRulesOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [pauseConfirm, setPauseConfirm] = useState<"pause" | "resume" | null>(null);
  const [leaveConfirm, setLeaveConfirm] = useState(false);
  const [chatText, setChatText] = useState("");
  const [spinBusy, setSpinBusy] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const kickedRef = useRef(false);

  const fx = useTableFx({ stageRef, snap });

  useEffect(() => { void params.then((p) => setCode(p.code.toUpperCase())); }, [params]);

  const leaveForKick = useCallback((roomCode: string, message: string) => {
    if (kickedRef.current) return;
    kickedRef.current = true;
    try {
      window.sessionStorage.setItem("momo_kicked_notice", JSON.stringify({
        code: roomCode, message, at: Date.now(),
      }));
    } catch { /* 忽略存储异常 */ }
    window.location.href = "/";
  }, []);

  const refresh = useCallback(async () => {
    if (!code) return;
    try {
      const res = await apiFetch<{ room: PersonalSnapshot }>(`/api/rooms/${code}`);
      setSnap(res.room);
      setClockOffset(res.room.serverNow - Date.now());
      setError("");
    } catch (e) {
      const err = e as ApiError;
      if (err.code === "KICKED") {
        leaveForKick(code, err.message || "你已被房主请出房间");
        return;
      }
      setError(err.message);
    }
  }, [code, leaveForKick]);

  const send = useCallback(async (
    action: GameAction,
    options?: { silent?: boolean },
  ): Promise<{ ok: boolean; error?: string; code?: string }> => {
    if (!code) return { ok: false, error: "缺少房间号", code: "NO_ROOM" };
    try {
      const res = await apiFetch<{ ok: boolean; error?: string; code?: string }>(`/api/rooms/${code}/action`, {
        method: "POST", body: JSON.stringify(action),
      });
      if (!res.ok) {
        if (!options?.silent) setNotice(res.error || "操作失败");
        return { ok: false, error: res.error, code: res.code };
      }
      await refresh();
      return { ok: true };
    } catch (e) {
      const err = e as ApiError;
      if (!options?.silent) setNotice(err.message || "操作失败");
      return { ok: false, error: err.message, code: err.code };
    }
  }, [code, refresh]);

  useEffect(() => {
    if (!code) return;
    getClientId();
    const p = getProfile();
    void apiFetch(`/api/rooms/${code}/join`, {
      method: "POST", body: JSON.stringify({ password: null, name: p.name, avatar: p.avatar }),
    }).then(refresh).catch(() => refresh());

    let ws: WebSocket | null = null;
    let openedOnce = false;
    let retries = 0;
    let closed = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let handshakeTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (closed) return;
      try {
        ws = new WebSocket(wsUrl(code, getClientId()));
      } catch {
        degradeToPolling();
        return;
      }
      const attempt = ws;
      // 握手超时保护：某些环境（如本地 next dev）WS 连接会一直挂起而不触发 close，超时后立即降级轮询
      handshakeTimer = setTimeout(() => {
        if (!closed && attempt.readyState !== WebSocket.OPEN) {
          try { attempt.close(); } catch { /* 忽略 */ }
          degradeToPolling();
        }
      }, 1200);
      ws.onopen = () => {
        if (handshakeTimer) { clearTimeout(handshakeTimer); handshakeTimer = null; }
        openedOnce = true;
        retries = 0;
        setWsState("online");
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as {
            type: string;
            events?: Array<{ type?: string; message?: string; playerId?: string }>;
          };
          if (msg.type === "sync") {
            const myId = getClientId();
            const kickEvent = msg.events?.find((e) => e.type === "kick" && e.playerId === myId);
            if (kickEvent) {
              leaveForKick(code, kickEvent.message || "你已被房主请出房间");
              return;
            }
            void refresh();
            const last = msg.events?.slice(-1)[0];
            if (last?.message) setNotice(last.message);
          }
        } catch { /* 忽略 */ }
      };
      ws.onclose = () => {
        if (handshakeTimer) { clearTimeout(handshakeTimer); handshakeTimer = null; }
        if (closed) return;
        // 首次就握手失败（例如本地 next dev 不支持 WS 升级）：立即降级轮询，不让牌桌干等重连
        if (!openedOnce) {
          degradeToPolling();
          return;
        }
        retries++;
        if (retries >= 3) {
          degradeToPolling();
        } else {
          setWsState("connecting");
          reconnectTimer = setTimeout(connect, Math.min(1500 * retries, 8000));
        }
      };
      ws.onerror = () => { ws?.close(); };
    };

    const degradeToPolling = () => {
      setWsState("polling");
      if (!pollTimer) {
        void refresh();
        pollTimer = setInterval(refresh, 2000);
      }
      if (!reconnectTimer) reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, 20000);
    };

    connect();
    const pingTimer = setInterval(() => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "ping" }));
      void send({ type: "heartbeat" });
    }, 25_000);

    return () => {
      closed = true;
      ws?.close();
      if (pollTimer) clearInterval(pollTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (handshakeTimer) clearTimeout(handshakeTimer);
      clearInterval(pingTimer);
    };
  }, [code, refresh, send, leaveForKick]);

  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  // 回合结束或离开出牌阶段时，清掉已选牌与万能牌弹窗
  useEffect(() => {
    if (!snap) return;
    const mine = snap.status === "playing" && snap.myId && snap.currentTurnPlayerId === snap.myId;
    if (!mine) {
      setSelectedCardId(null);
      setPendingWild(null);
    }
  }, [snap]);

  // 转盘指针转满 3 秒后，服务端在下一次读取/动作时结算罚摸；客户端到点主动拉一次快照
  const rouletteResolveAt = snap?.roulette && !snap.roulette.settled ? snap.roulette.resolveAt : null;
  useEffect(() => {
    if (rouletteResolveAt === null) return;
    const wait = Math.max(0, rouletteResolveAt - (Date.now() + clockOffset)) + 150;
    const timer = setTimeout(() => { void refresh(); }, wait);
    return () => clearTimeout(timer);
  }, [rouletteResolveAt, clockOffset, refresh]);

  useEffect(() => {
    if (!kickTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setKickTarget(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [kickTarget]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setDock((d) => (d === "none" ? d : "none"));
      setPendingWild(null);
      setRulesOpen(false);
      setHistoryOpen(false);
      setPasswordOpen(false);
      setPauseConfirm(null);
      setLeaveConfirm(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // UNO 窗口关闭 / 功能牌展示锁结束 / 窗口结束回到下家回合时，主动拉取快照让阶段及时切换
  useEffect(() => {
    if (!snap || snap.paused) return;
    const nowServer = Date.now() + clockOffset;
    const targets: number[] = [];
    if (snap.unoWindow && !snap.unoWindow.resolved) targets.push(snap.unoWindow.deadlineMs);
    if (snap.status === "playing" && snap.phase === "uno_window" && snap.turnStartsAt) {
      targets.push(snap.turnStartsAt);
    }
    const upcoming = targets.filter((t) => t > nowServer - 60);
    if (upcoming.length === 0) return;
    const nextAt = Math.min(...upcoming);
    const wait = Math.max(0, nextAt - nowServer) + 120;
    const timer = setTimeout(() => { void refresh(); }, Math.min(wait, 8000));
    return () => clearTimeout(timer);
  }, [snap, clockOffset, refresh]);

  const serverNow = tick + clockOffset;
  const paused = Boolean(snap?.paused);
  const turnStartsAt = snap?.turnStartsAt ?? 0;
  const turnActive = Boolean(snap && snap.status === "playing" && !paused && serverNow >= turnStartsAt);
  // 暂停时冻结倒计时；回合缓冲/功能牌展示期间显示完整回合时间，等 turnStartsAt 到达后才开始倒数
  const timerNow = paused && snap?.pausedAt ? snap.pausedAt : Math.max(serverNow, turnStartsAt);
  const activeUnoWindow = snap?.unoWindow && !snap.unoWindow.resolved ? snap.unoWindow : null;
  const remainingMs = activeUnoWindow
    ? Math.max(0, activeUnoWindow.deadlineMs - timerNow)
    : snap?.turnDeadlineMs
      ? Math.max(0, snap.turnDeadlineMs - timerNow)
      : 0;
  const rouletteBusy = Boolean(snap?.roulette && !snap.roulette.settled);
  const myTurn = Boolean(
    snap && snap.myId && snap.currentTurnPlayerId === snap.myId && snap.status === "playing"
    && snap.phase === "awaiting_play" && turnActive && !rouletteBusy,
  );
  const isHost = Boolean(snap && snap.myId === snap.hostId);
  const playableHand = useMemo(() => {
    if (!snap || !myTurn) return new Set<string>();
    const color = snap.pendingColor ?? (snap.topCard && snap.topCard.color !== "wild" ? snap.topCard.color : null);
    return new Set(snap.myHand.filter((c) => canPlay(c, snap.topCard, color)).map((c) => c.id));
  }, [snap, myTurn]);
  const selectedCard = useMemo(() => {
    if (!snap || !selectedCardId || !playableHand.has(selectedCardId)) return null;
    return snap.myHand.find((c) => c.id === selectedCardId) ?? null;
  }, [snap, selectedCardId, playableHand]);
  const wildCard = useMemo(() => {
    if (!snap || !pendingWild) return null;
    return snap.myHand.find((c) => c.id === pendingWild) ?? null;
  }, [snap, pendingWild]);

  const handlePlay = useCallback(async (cardId: string, color?: CardColor) => {
    const card = snap?.myHand.find((c) => c.id === cardId);
    if (!card) return;
    if (card.color === "wild" && !color) {
      setPendingWild(cardId);
      return;
    }
    setPendingWild(null);
    setSelectedCardId(null);
    await send({ type: "play_card", cardId, chosenColor: color });
  }, [snap, send]);

  const selectCard = (cardId: string) => {
    setSelectedCardId((prev) => (prev === cardId ? null : cardId));
  };

  const quickPlay = (cardId: string) => {
    const card = snap?.myHand.find((c) => c.id === cardId);
    if (!card) return;
    if (card.color === "wild") {
      setSelectedCardId(cardId);
      setPendingWild(cardId);
      return;
    }
    void handlePlay(cardId);
  };

  const handlePlaySelected = () => {
    if (!selectedCard) return;
    if (selectedCard.color === "wild") {
      setPendingWild(selectedCard.id);
      return;
    }
    void handlePlay(selectedCard.id);
  };

  const handleDraw = useCallback(() => {
    if (!myTurn) return;
    setSelectedCardId(null);
    setPendingWild(null);
    void send({ type: "draw_card" });
  }, [myTurn, send]);

  const handleSpinRoulette = useCallback(async () => {
    if (spinBusy) return;
    setSpinBusy(true);
    try {
      await send({ type: "spin_roulette" });
    } finally {
      setSpinBusy(false);
    }
  }, [send, spinBusy]);

  const handleDismissRoulette = useCallback(() => {
    void send({ type: "dismiss_roulette" });
  }, [send]);

  const copyText = useCallback(async (text: string, okMessage: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
      }
      setNotice(okMessage);
    } catch {
      setNotice("复制失败，请手动复制");
    }
  }, []);

  const handleShare = () => {
    void copyText(window.location.href, "房间链接已复制，快分享给朋友吧！");
  };

  const handleCopyCode = () => {
    if (!snap) return;
    void copyText(snap.code, `房号 ${snap.code} 已复制`);
  };

  const handleToggleReady = useCallback(() => {
    if (!snap || snap.myId === snap.hostId) return;
    const me = snap.players.find((p) => p.id === snap.myId);
    void send({ type: "set_ready", ready: !(me?.ready ?? false) });
  }, [snap, send]);

  /** 点击「设置密码 / 修改密码」先弹二次确认弹框，不直接修改 */
  const handlePassword = () => {
    if (!snap || snap.myId !== snap.hostId) return;
    setPasswordOpen(true);
  };

  const submitPassword = async (password: string | null): Promise<string | null> => {
    const wasSet = Boolean(snap?.hasPassword);
    const res = await send({ type: "change_password", password }, { silent: true });
    if (!res.ok) return res.error || "保存失败，请稍后再试";
    setPasswordOpen(false);
    setNotice(password ? (wasSet ? "房间密码已修改" : "房间密码已设置") : "已取消房间密码");
    return null;
  };

  const handleLeave = async () => {
    await apiFetch(`/api/rooms/${code}`, { method: "DELETE" }).catch(() => {});
    window.location.href = "/";
  };

  /** 游玩期间强制离开需要二次确认；其他阶段直接离开 */
  const requestLeave = () => {
    if (snap?.status === "playing") {
      setLeaveConfirm(true);
      return;
    }
    void handleLeave();
  };

  const confirmLeave = () => {
    setLeaveConfirm(false);
    void handleLeave();
  };

  const confirmPause = async () => {
    const kind = pauseConfirm;
    setPauseConfirm(null);
    if (!kind) return;
    await send({ type: "request_pause", kind });
  };

  const submitChat = async () => {
    const content = chatText.trim();
    if (!content) return;
    const res = await send({ type: "chat", content }, { silent: true });
    if (res.ok) setChatText("");
    else setNotice(res.error || "发送失败");
  };

  const sendSticker = (stickerId: string) => {
    setDock("none");
    void send({ type: "send_sticker", stickerId });
  };

  const requestKick = (player: { id: string; name: string; avatar: string }) => {
    if (!snap) return;
    if (snap.status === "playing") {
      fx.pushBubble(player.id, { kind: "text", text: "游戏进行中，不能请人出去哦~" });
      return;
    }
    setKickTarget(player);
  };

  const confirmKick = async () => {
    if (!kickTarget) return;
    const target = kickTarget;
    setKickTarget(null);
    const res = await send({ type: "kick_player", targetId: target.id }, { silent: true });
    if (!res.ok) {
      if (res.code === "GAME_IN_PROGRESS") {
        fx.pushBubble(target.id, { kind: "text", text: res.error || "游戏进行中，不能请人出去哦~" });
      } else {
        setNotice(res.error || "请人出去失败");
      }
    }
  };

  if (!snap) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="panel-cute p-10">
          <Mascot size={96} mood="surprise" />
          <h1 className="mt-4 text-xl font-black">{error || "正在进入房间..."}</h1>
          <Link href="/" className="btn-soft mt-6">返回大厅</Link>
        </div>
      </main>
    );
  }

  const mySeat = snap.players.find((p) => p.id === snap.myId);
  const unoWindow = snap.unoWindow && !snap.unoWindow.resolved ? snap.unoWindow : null;
  const unoRemaining = unoWindow ? Math.max(0, Math.ceil((unoWindow.deadlineMs - timerNow) / 1000)) : 0;
  const unoTarget = unoWindow ? snap.players.find((p) => p.id === unoWindow.playerId) : null;
  const isUnoTarget = Boolean(unoWindow && unoWindow.playerId === snap.myId);
  const canCallUno = Boolean(unoWindow && !paused && isUnoTarget && snap.myHand.length === 1 && !mySeat?.unoCalled);
  // 只有下家可以审判（服务端同样校验）
  const canJudge = Boolean(
    unoWindow && !paused && snap.myId && unoWindow.playerId !== snap.myId
    && unoWindow.judgeId === snap.myId && !unoWindow.challengedBy.includes(snap.myId),
  );

  // 暂停 / 恢复继续 全票表决状态
  const pauseVote = snap.pauseVote;
  const pauseRequester = pauseVote ? snap.players.find((p) => p.id === pauseVote.requesterId) ?? null : null;
  const pauseVoteOthersCount = Math.max(1, snap.playerCount - 1);
  const myPauseUsed = snap.pauseUsedIds.includes(snap.myId);
  const isPausingVoter = Boolean(
    pauseVote && pauseVote.requesterId !== snap.myId && !pauseVote.approvals.includes(snap.myId),
  );
  const pauseLabel = paused ? "恢复继续" : "申请暂停";
  const pauseDisabled = snap.status !== "playing" || Boolean(pauseVote) || (!paused && myPauseUsed);

  // 桌布上的 UNO 按钮始终占位：窗口开启时变成可点的“拍下 UNO / 审判”，其余时间显示当前状态
  const unoBtn: { state: "idle" | "window" | "call" | "judge"; main: string; sub: string; onClick?: () => void } = (() => {
    if (unoWindow && canCallUno) {
      return { state: "call", main: "拍下 UNO!", sub: `${unoRemaining}s 点击拍下`, onClick: () => { void send({ type: "call_uno" }); } };
    }
    if (unoWindow && canJudge) {
      return {
        state: "judge",
        main: "UNO 审判",
        sub: `审 ${unoTarget?.name ?? "玩家"} · ${unoRemaining}s`,
        onClick: () => { void send({ type: "challenge_uno", targetId: unoWindow.playerId }); },
      };
    }
    if (unoWindow) {
      return {
        state: "window",
        main: "UNO!",
        sub: isUnoTarget ? `已拍 · ${unoRemaining}s` : `${unoTarget?.name ?? "玩家"} 剩 1 张 · ${unoRemaining}s`,
      };
    }
    return { state: "idle", main: "UNO!", sub: "剩 1 张时拍下" };
  })();
  const secondsLeft = Math.max(0, Math.ceil(remainingMs / 1000));
  const timerLow = snap.status === "playing" && !rouletteBusy && !paused && !unoWindow && remainingMs <= 3000;
  const roulette = snap.roulette ?? null;
  const rouletteMine = Boolean(roulette && roulette.playerId === snap.myId);
  const rouletteSpinning = Boolean(roulette && !roulette.settled && roulette.result !== null);
  const rouletteVictim = roulette ? snap.players.find((p) => p.id === roulette.playerId) ?? null : null;
  const rouletteGateOpen = !paused && serverNow >= turnStartsAt;
  const timerText = snap.status !== "playing" ? "--" : paused ? String(secondsLeft) : rouletteSpinning ? "…" : String(secondsLeft);

  return (
    <main className="table-page mx-auto flex w-full max-w-[1180px] flex-col">
      <header className="room-topbar">
        <div className="room-topbar-left">
          <div className="room-code-chip">
            <span className="room-code-text">{snap.code}</span>
            <span className={clsx("tag-cute", snap.type === "party" ? "bg-grape-soft text-ink" : "bg-mint-soft text-ink")}>
              {snap.type === "party" ? "聚会房" : "普通房"} {snap.playerCount}/{snap.maxPlayers}
            </span>
          </div>
          {isHost && (
            <>
              <button type="button" className="btn-soft room-top-btn" onClick={handleCopyCode} aria-label="复制房号" title="复制房号">
                <Copy size={14} /><span className="hidden sm:inline">复制房号</span>
              </button>
              <button type="button" className="btn-soft room-top-btn" onClick={handleShare} aria-label="复制链接" title="复制链接">
                <Link2 size={14} /><span className="hidden sm:inline">复制链接</span>
              </button>
            </>
          )}
          <span
            className={clsx("tag-cute ws-pill", wsState === "online" ? "bg-mint-soft" : "bg-lemon-soft")}
            title="与服务器的同步方式"
          >
            <i className="ws-dot" aria-hidden="true" />
            {wsState === "online" ? "实时已连接" : wsState === "polling" ? "轮询同步中" : "连接中"}
          </span>
        </div>
        <div className="room-topbar-right">
          {snap.status === "playing" && (
            <button
              type="button"
              className={clsx("btn-soft room-top-btn pause-btn", paused && "is-resume", pauseVote && "is-voting")}
              disabled={pauseDisabled}
              onClick={() => setPauseConfirm(paused ? "resume" : "pause")}
              aria-label={pauseLabel}
              title={
                !paused && myPauseUsed
                  ? "本局已使用过暂停申请"
                  : pauseVote
                    ? "暂停表决进行中"
                    : pauseLabel
              }
            >
              {paused ? <Play size={14} /> : <Pause size={14} />}
              <span className="hidden sm:inline">{pauseLabel}</span>
            </button>
          )}
          <button
            type="button"
            className="btn-soft room-top-btn history-btn"
            onClick={() => setHistoryOpen(true)}
            aria-label={`对局记录（${snap.matchHistory.length} 局）`}
            title="对局记录"
          >
            <History size={14} /><span className="hidden sm:inline">对局记录</span>
            {snap.matchHistory.length > 0 && <span className="history-count">{snap.matchHistory.length}</span>}
          </button>
          <button type="button" className="btn-soft room-top-btn" onClick={() => setRulesOpen(true)} aria-label="游戏规则" title="游戏规则">
            <BookOpen size={14} /><span className="hidden sm:inline">游戏规则</span>
          </button>
          <button type="button" className="btn-soft room-top-btn" onClick={requestLeave} aria-label="离开" title="离开">
            <LogOut size={14} /><span className="hidden sm:inline">离开</span>
          </button>
        </div>
      </header>

      {paused && (
        <div className="pause-pill is-paused" role="status" aria-live="polite">
          对局已暂停 · 等待全票同意恢复
        </div>
      )}
      {!paused && pauseVote && (
        <div className="pause-pill is-voting" role="status" aria-live="polite">
          {pauseRequester?.name ?? "玩家"} 申请{pauseVote.kind === "pause" ? "暂停" : "恢复继续"} · 已同意 {pauseVote.approvals.length}/{pauseVoteOthersCount}
        </div>
      )}

      <TableStage
        stageRef={stageRef}
        snap={snap}
        nowMs={serverNow}
        remainingMs={remainingMs}
        bubbles={fx.bubbles}
        fxList={fx.fxList}
        banner={fx.banner}
        seatFx={fx.seatFx}
        heldTop={fx.heldTop}
        dirFlip={fx.dirFlip}
        deckWiggle={fx.deckWiggle}
        canKick={isHost}
        showcase={fx.showcase}
        exitNotice={fx.exitNotice}
        onStart={() => void send({ type: "start_game" })}
        onToggleReady={handleToggleReady}
        onCopyCode={handleCopyCode}
        onCopy={handleShare}
        onPassword={handlePassword}
        onDraw={handleDraw}
        onKick={requestKick}
      >
        {/* 桌布上的出牌操作区：倒计时（抖动闹钟）独占一行，正下方是 出牌 / 跳过 / UNO */}
        <div className="table-action-zone">
          <div
            className={clsx(
              "turn-timer",
              (snap.status !== "playing" || rouletteSpinning || paused || Boolean(unoWindow)) && "is-idle",
              timerLow && "is-low",
            )}
            role="timer"
            aria-label={
              snap.status === "playing"
                ? paused
                  ? "对局已暂停"
                  : unoWindow
                    ? `UNO 窗口剩余 ${unoRemaining} 秒`
                    : rouletteSpinning
                      ? "命运转盘转动中"
                      : `剩余 ${secondsLeft} 秒`
                : "等待开局"
            }
          >
            <span className="turn-alarm"><AlarmClock ringing={snap.status === "playing" && !rouletteSpinning && !paused && !unoWindow} /></span>
            <b>{timerText}</b>
            <i>s</i>
          </div>
          <div className="table-controls" role="group" aria-label="出牌操作">
          <button
            type="button"
            className={clsx("table-btn btn-play", selectedCard && "is-ready")}
            disabled={!selectedCard}
            onClick={handlePlaySelected}
            aria-label="出牌"
            title={selectedCard ? `出牌：${cardFullLabel(selectedCard)}` : "出牌"}
          >
            <Play size={18} />
            <span className="tb-text"><b>出牌</b></span>
          </button>
          <button
            type="button"
            className="table-btn btn-skip"
            disabled={!myTurn}
            onClick={handleDraw}
            aria-label="跳过：摸 1 张结束回合"
            title="跳过：摸 1 张结束回合"
          >
            <SkipForward size={18} />
            <span className="tb-text"><b>跳过</b></span>
          </button>
          <button
            type="button"
            className={clsx("table-btn btn-uno", `is-${unoBtn.state}`)}
            disabled={!unoBtn.onClick}
            onClick={unoBtn.onClick}
            aria-label={`${unoBtn.main}：${unoBtn.sub}`}
            title={unoBtn.sub}
          >
            <ShieldAlert size={18} />
            <span className="tb-text"><b>{unoBtn.main}</b></span>
          </button>
          </div>
        </div>

        {/* 桌布右下角：表情 / 发言 */}
        <div className="table-tools" role="group" aria-label="互动">
          <button
            type="button"
            className={clsx("table-tool tool-sticker", dock === "stickers" && "is-active")}
            aria-expanded={dock === "stickers"}
            onClick={() => setDock((d) => (d === "stickers" ? "none" : "stickers"))}
          >
            <Smile size={17} />
            <span>表情</span>
          </button>
          <button
            type="button"
            className={clsx("table-tool tool-chat", dock === "chat" && "is-active")}
            aria-expanded={dock === "chat"}
            onClick={() => setDock((d) => (d === "chat" ? "none" : "chat"))}
          >
            <MessageCircle size={17} />
            <span>发言</span>
          </button>
        </div>

        <HandZone
          hand={snap.myHand}
          playableHand={playableHand}
          myTurn={myTurn}
          selectedCardId={selectedCard?.id ?? null}
          status={snap.status}
          dealSignal={fx.dealSignal}
          onSelect={selectCard}
          onQuickPlay={quickPlay}
        />

        {dock === "chat" && (
          <ChatDock
            mode="chat"
            chat={snap.chat}
            stickers={snap.stickers}
            myId={snap.myId}
            value={chatText}
            onChange={setChatText}
            onSend={() => void submitChat()}
            onSticker={sendSticker}
            onClose={() => setDock("none")}
          />
        )}
        {dock === "stickers" && (
          <ChatDock
            mode="stickers"
            chat={snap.chat}
            stickers={snap.stickers}
            myId={snap.myId}
            value={chatText}
            onChange={setChatText}
            onSend={() => void submitChat()}
            onSticker={sendSticker}
            onClose={() => setDock("none")}
          />
        )}
      </TableStage>

      {notice && <div className="room-toast" role="status" aria-live="polite">{notice}</div>}

      {rulesOpen && <RulesModal onClose={() => setRulesOpen(false)} />}

      {historyOpen && (
        <MatchHistoryModal
          records={snap.matchHistory}
          myId={snap.myId}
          onClose={() => setHistoryOpen(false)}
        />
      )}

      {passwordOpen && isHost && (
        <PasswordModal
          hasPassword={snap.hasPassword}
          onCancel={() => setPasswordOpen(false)}
          onConfirm={submitPassword}
        />
      )}

      {/* 命运转盘：只有被选中的玩家弹出转盘与开始按钮（功能牌展示/暂停期间延后显示） */}
      {roulette && rouletteMine && rouletteGateOpen && (
        <RouletteWheel
          roulette={roulette}
          serverNow={serverNow}
          busy={spinBusy}
          onStart={() => void handleSpinRoulette()}
          onDismiss={handleDismissRoulette}
        />
      )}
      {roulette && !rouletteMine && !roulette.settled && (
        <div className="roulette-wait-pill" role="status" aria-live="polite">
          <span aria-hidden="true">☠</span>
          {roulette.result === null
            ? `等待 ${rouletteVictim?.name ?? "玩家"} 转动命运转盘…`
            : `${rouletteVictim?.name ?? "玩家"} 正在转动命运转盘…`}
        </div>
      )}

      {kickTarget && (
        <div className="modal-mask" role="presentation" onClick={() => setKickTarget(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="kick-confirm-title"
            className="modal-card panel-cute animate-pop" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2 border-sakura-soft bg-sakura-soft text-3xl">
              {kickTarget.avatar}
            </div>
            <h3 id="kick-confirm-title" className="mt-3 text-lg font-black">请 {kickTarget.name} 出去？</h3>
            <p className="mt-2 text-xs font-bold leading-relaxed text-ink-soft">
              被请出去的小伙伴会回到大厅，并且无法再加入这个房间哦。
            </p>
            <div className="mt-5 flex justify-center gap-3">
              <button className="btn-soft text-xs" autoFocus onClick={() => setKickTarget(null)}>再想想</button>
              <button className="btn-cute bg-sakura text-xs" onClick={() => void confirmKick()}>
                <UserX size={14} /> 确认请出去
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingWild && wildCard && (
        <div className="modal-mask wild-mask" role="presentation" onClick={() => setPendingWild(null)}>
          <div role="dialog" aria-modal="true" aria-label="选择万能牌颜色"
            className="wild-card panel-cute animate-pop" onClick={(e) => e.stopPropagation()}>
            <div className="wild-preview"><UnoCard card={wildCard} size="lg" /></div>
            <h3 className="wild-title">选一个颜色 ✦</h3>
            <p className="wild-sub">打出「{cardFullLabel(wildCard)}」，由你来指定接下来的颜色</p>
            <div className="wild-options">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className="wild-orb"
                  data-color={c}
                  aria-label={`指定${colorText(c)}`}
                  onClick={() => void handlePlay(pendingWild, c)}
                >
                  <span style={{ backgroundColor: COLOR_HEX[c] }}>{colorText(c, true)}</span>
                </button>
              ))}
            </div>
            <button type="button" className="btn-soft mt-1 text-xs" onClick={() => setPendingWild(null)}>再想想</button>
          </div>
        </div>
      )}

      {/* 暂停 / 恢复继续 二次确认 */}
      {pauseConfirm && (
        <div className="modal-mask" role="presentation" onClick={() => setPauseConfirm(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="pause-confirm-title"
            className="modal-card panel-cute animate-pop" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2 border-sky-soft bg-sky-soft text-ink">
              {pauseConfirm === "resume" ? <Play size={28} /> : <Pause size={28} />}
            </div>
            <h3 id="pause-confirm-title" className="mt-3 text-lg font-black">
              {pauseConfirm === "resume" ? "申请恢复继续？" : "申请暂停对局？"}
            </h3>
            <p className="mt-2 text-xs font-bold leading-relaxed text-ink-soft">
              {pauseConfirm === "resume"
                ? "需要其他所有玩家全部同意后才会恢复倒计时与出牌。"
                : "需要其他所有玩家全部同意后才会暂停对局与全部倒计时；每位玩家每局只能申请暂停 1 次。"}
            </p>
            <div className="mt-5 flex justify-center gap-3">
              <button className="btn-soft text-xs" autoFocus onClick={() => setPauseConfirm(null)}>再想想</button>
              <button className="btn-cute bg-sky text-xs" onClick={() => void confirmPause()}>
                {pauseConfirm === "resume" ? "发送恢复申请" : "发送暂停申请"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 其他玩家收到暂停 / 恢复表决 */}
      {isPausingVoter && pauseVote && (
        <div className="modal-mask" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="pause-vote-title"
            className="modal-card panel-cute animate-pop">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2 border-lemon-soft bg-lemon-soft text-3xl">
              {pauseRequester?.avatar ?? "🙋"}
            </div>
            <h3 id="pause-vote-title" className="mt-3 text-lg font-black">
              {pauseRequester?.name ?? "玩家"} 申请{pauseVote.kind === "pause" ? "暂停对局" : "恢复继续"}
            </h3>
            <p className="mt-2 text-xs font-bold leading-relaxed text-ink-soft">
              需要除发起人外的其他玩家全票同意才会生效。当前已同意 {pauseVote.approvals.length}/{pauseVoteOthersCount}。
            </p>
            <div className="mt-5 flex justify-center gap-3">
              <button className="btn-soft text-xs" onClick={() => void send({ type: "vote_pause", approve: false })}>
                拒绝
              </button>
              <button className="btn-cute bg-mint text-xs" onClick={() => void send({ type: "vote_pause", approve: true })}>
                同意
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 游玩期间强制离开：二次确认 */}
      {leaveConfirm && (
        <div className="modal-mask" role="presentation" onClick={() => setLeaveConfirm(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="leave-confirm-title"
            className="modal-card panel-cute animate-pop" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2 border-sakura-soft bg-sakura-soft text-3xl">
              <LogOut size={28} />
            </div>
            <h3 id="leave-confirm-title" className="mt-3 text-lg font-black">确定要离开房间吗？</h3>
            <p className="mt-2 text-xs font-bold leading-relaxed text-ink-soft">
              当前牌局正在进行中。离开后你的座位和手牌会被清除，其他玩家将继续游戏。
            </p>
            <div className="mt-5 flex justify-center gap-3">
              <button className="btn-soft text-xs" autoFocus onClick={() => setLeaveConfirm(false)}>继续游戏</button>
              <button className="btn-cute bg-sakura text-xs" onClick={confirmLeave}>
                <LogOut size={14} /> 确认离开
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
