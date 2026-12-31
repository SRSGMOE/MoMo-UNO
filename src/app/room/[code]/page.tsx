"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Copy, Crown, LogOut, Play, Send, ShieldAlert, Smile, Timer, UserX, Lock, PlusCircle } from "lucide-react";
import { Mascot } from "@/components/Mascot";
import { CardBack, COLOR_HEX, UnoCard } from "@/components/UnoCard";
import { apiFetch, getClientId, getProfile, wsUrl } from "@/lib/client";
import { canPlay } from "@/lib/engine";
import type { CardColor, GameAction, PersonalSnapshot } from "@/lib/types";

const COLORS: CardColor[] = ["red", "yellow", "blue", "green"];

export default function RoomPage({ params }: { params: Promise<{ code: string }> }) {
  const [code, setCode] = useState("");
  const [snap, setSnap] = useState<PersonalSnapshot | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [clockOffset, setClockOffset] = useState(0);
  const [tick, setTick] = useState(Date.now());
  const [chatText, setChatText] = useState("");
  const [showStickers, setShowStickers] = useState(false);
  const [pendingWild, setPendingWild] = useState<string | null>(null);
  const [wsState, setWsState] = useState<"connecting" | "online" | "polling">("connecting");
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => { void params.then((p) => setCode(p.code.toUpperCase())); }, [params]);

  const refresh = useCallback(async () => {
    if (!code) return;
    try {
      const res = await apiFetch<{ room: PersonalSnapshot }>(`/api/rooms/${code}`);
      setSnap(res.room);
      setClockOffset(res.room.serverNow - Date.now());
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [code]);

  const send = useCallback(async (action: GameAction) => {
    if (!code) return;
    try {
      const res = await apiFetch<{ ok: boolean; error?: string }>(`/api/rooms/${code}/action`, {
        method: "POST", body: JSON.stringify(action),
      });
      if (!res.ok) setNotice(res.error || "操作失败");
      await refresh();
    } catch (e) {
      setNotice((e as Error).message);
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
    let retries = 0;
    let closed = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (closed) return;
      try {
        ws = new WebSocket(wsUrl(code, getClientId()));
      } catch {
        degradeToPolling();
        return;
      }
      ws.onopen = () => { retries = 0; setWsState("online"); };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as { type: string; events?: Array<{ message: string }> };
          if (msg.type === "sync") {
            void refresh();
            const last = msg.events?.slice(-1)[0];
            if (last?.message) setNotice(last.message);
          }
        } catch { /* 忽略 */ }
      };
      ws.onclose = () => {
        if (closed) return;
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
      if (!pollTimer) pollTimer = setInterval(refresh, 2000);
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
      clearInterval(pingTimer);
    };
  }, [code, refresh, send]);

  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [snap?.chat.length]);
  useEffect(() => { if (notice) { const t = setTimeout(() => setNotice(""), 4000); return () => clearTimeout(t); } }, [notice]);

  const serverNow = tick + clockOffset;
  const remainingSec = snap?.turnDeadlineMs ? Math.max(0, Math.ceil((snap.turnDeadlineMs - serverNow) / 1000)) : 0;
  const myTurn = Boolean(snap && snap.myId && snap.currentTurnPlayerId === snap.myId && snap.status === "playing");
  const myPlayer = snap?.players.find((p) => p.id === snap.myId);
  const isHost = Boolean(snap && snap.myId === snap.hostId);
  const playableHand = useMemo(() => {
    if (!snap || !myTurn) return new Set<string>();
    const color = snap.pendingColor ?? (snap.topCard && snap.topCard.color !== "wild" ? snap.topCard.color : null);
    return new Set(snap.myHand.filter((c) => canPlay(c, snap.topCard, color)).map((c) => c.id));
  }, [snap, myTurn]);

  const handlePlay = (cardId: string, color?: CardColor) => {
    const card = snap?.myHand.find((c) => c.id === cardId);
    if (!card) return;
    if (card.color === "wild" && !color) { setPendingWild(cardId); return; }
    setPendingWild(null);
    void send({ type: "play_card", cardId, chosenColor: color });
  };

  const handleLeave = async () => {
    await apiFetch(`/api/rooms/${code}`, { method: "DELETE" }).catch(() => {});
    window.location.href = "/";
  };

  if (!snap) {
    return <main className="mx-auto max-w-2xl px-4 py-16 text-center panel-cute p-10">
      <Mascot size={96} mood="surprise" />
      <h1 className="mt-4 text-xl font-black">{error || "正在进入房间..."}</h1>
      <Link href="/" className="btn-soft mt-6">返回大厅</Link>
    </main>;
  }

  const unoWindow = snap.unoWindow && !snap.unoWindow.resolved ? snap.unoWindow : null;
  const unoRemaining = unoWindow ? Math.max(0, Math.ceil((unoWindow.deadlineMs - serverNow) / 1000)) : 0;
  const canCallUno = Boolean(unoWindow && unoWindow.playerId === snap.myId && snap.myHand.length === 1);

  return (
    <main className="room-page mx-auto max-w-6xl px-4 py-6">
      <div className="room-topbar mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/" className="btn-soft text-xs"><ArrowLeft size={15} /> 大厅</Link>
          <div className="panel-cute px-4 py-2">
            <span className="text-lg font-black tracking-widest">{snap.code}</span>
            <span className={`ml-2 tag-cute ${snap.type === "party" ? "bg-grape-soft" : "bg-mint-soft"}`}>
              {snap.type === "party" ? "聚会房" : "普通房"} {snap.playerCount}/{snap.maxPlayers}
            </span>
          </div>
          <button className="btn-soft text-xs" onClick={() => { void navigator.clipboard?.writeText(window.location.href); setNotice("房间链接已复制，快分享给朋友吧！"); }}>
            <Copy size={14} /> 分享
          </button>
          <span className={`tag-cute ${wsState === "online" ? "bg-mint-soft" : "bg-lemon-soft"}`}>
            {wsState === "online" ? "实时已连接" : wsState === "polling" ? "轮询同步中" : "连接中"}
          </span>
        </div>
        <button className="btn-soft text-xs" onClick={handleLeave}><LogOut size={14} /> 离开</button>
      </div>

      {notice && <div className="room-notice mb-4 rounded-2xl border-2 border-sakura bg-sakura-soft px-4 py-2.5 text-sm font-bold animate-pop">{notice}</div>}

      <div className="room-main-grid grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="room-left-col space-y-5">
          <section className="room-status-panel panel-cute relative overflow-hidden p-6">
            <div className="room-status-top flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="rounded-2xl bg-white p-2 shadow-card">
                  {snap.topCard ? <UnoCard card={snap.topCard} size="md" /> : <CardBack size="md" />}
                </div>
                <div>
                  <div className="text-xs font-bold text-ink-soft">当前顶牌</div>
                  <div className="text-base font-black">
                    {snap.pendingColor ? `指定颜色：${snap.pendingColor}` : snap.topCard ? `${snap.topCard.color} · ${snap.topCard.value}` : "等待开局"}
                  </div>
                  <div className="text-xs font-semibold text-ink-soft">方向 {snap.direction === 1 ? "顺时针 ↻" : "逆时针 ↺"}</div>
                </div>
              </div>
              <div className={`room-timer flex items-center gap-2 rounded-3xl px-5 py-3 ${remainingSec <= 3 && snap.status === "playing" ? "bg-sakura-soft" : "bg-mint-soft"}`}>
                <Timer size={22} className="text-ink" />
                <div>
                  <div className="text-2xl font-black leading-none">{snap.status === "playing" ? `${remainingSec}s` : "--"}</div>
                  <div className="text-[11px] font-bold text-ink-soft">
                    {snap.turnDurationSec === 5 ? "受限加速 5 秒" : "正常出牌 10 秒"}
                  </div>
                </div>
              </div>
            </div>

            {unoWindow && (
              <div className="uno-window mt-4 rounded-3xl border-2 border-sakura bg-sakura-soft/90 p-4 animate-pop">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-black text-sm">
                    <ShieldAlert size={18} className="text-sakura" /> UNO 审判窗口 · 剩余 {unoRemaining}s
                  </div>
                  {canCallUno && (
                    <button className="btn-cute bg-sakura text-base" onClick={() => void send({ type: "call_uno" })}>
                      拍下 UNO！
                    </button>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {snap.myId && snap.myId !== unoWindow.playerId && !unoWindow.challengedBy.includes(snap.myId) && (
                    <button className="btn-cute bg-grape text-xs" onClick={() => void send({ type: "challenge_uno", targetId: unoWindow.playerId })}>
                      审判 {snap.players.find((x) => x.id === unoWindow.playerId)?.name}
                    </button>
                  )}
                  <span className="text-[11px] font-bold text-ink-soft">
                    已拍 UNO 仍被审判 → 审判者罚摸；未拍被审判 → 出牌者罚摸
                  </span>
                </div>
              </div>
            )}

            <div className="room-actions mt-5 flex flex-wrap gap-3">
              {snap.status === "waiting" && isHost && (
                <button className="btn-cute bg-mint" onClick={() => void send({ type: "start_game" })}>
                  <Play size={16} /> 开始牌局（需满足人数）
                </button>
              )}
              {snap.status === "waiting" && (
                <button className="btn-soft text-xs" onClick={() => {
                  const val = window.prompt("输入新密码（留空取消密码）");
                  if (val !== null) void send({ type: "change_password", password: val || null });
                }}><Lock size={14} /> {snap.hasPassword ? "修改/取消密码" : "设置密码"}</button>
              )}
              {snap.status === "finished" && isHost && (
                <button className="btn-cute bg-sakura" onClick={() => void send({ type: "extend_table", extraMinutes: 30 })}>
                  <PlusCircle size={16} /> 续桌 30 分钟
                </button>
              )}
              {snap.status === "finished" && <span className="tag-cute bg-lemon-soft">本桌已结束，房主可续桌</span>}
            </div>
          </section>

          <section className="player-panel panel-cute p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-black">牌桌上的小伙伴</h2>
              {isHost && <span className="tag-cute bg-sakura-soft"><Crown size={12} /> 你是房主</span>}
            </div>
            <div className="player-grid grid grid-cols-2 gap-3 sm:grid-cols-4">
              {snap.players.map((p) => (
                <div key={p.id} className={`player-card rounded-3xl border-2 p-3 text-center ${p.id === snap.currentTurnPlayerId ? "border-sakura bg-sakura-soft/70" : "border-white bg-cream"}`}>
                  <div className="player-avatar text-2xl">{p.avatar}</div>
                  <div className="player-name mt-1 truncate text-xs font-black">
                    {p.name} {p.isHost && <Crown size={12} className="inline text-lemon" />}
                  </div>
                  <div className="player-sub mt-1 text-[11px] font-bold text-ink-soft">
                    {p.cardCount} 张 · {p.score} 分
                  </div>
                  <div className="player-badges mt-1 flex justify-center gap-1">
                    {p.unoCalled && <span className="tag-cute bg-sakura text-white text-[10px] px-2 py-0.5">UNO</span>}
                    {p.restricted && <span className="tag-cute bg-lemon-soft text-[10px] px-2 py-0.5">受限 5s</span>}
                  </div>
                  {isHost && p.id !== snap.myId && (
                    <button className="player-kick mt-2 text-[11px] font-bold text-ink-soft hover:text-sakura"
                      onClick={() => void send({ type: "kick_player", targetId: p.id })}>
                      <UserX size={12} className="inline" /> 请出去
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className="hand-panel panel-cute p-5">
            <div className="hand-head mb-3 flex items-center justify-between">
              <h2 className="text-sm font-black">我的手牌（{snap.myHand.length}）</h2>
              {myTurn && <span className="tag-cute bg-mint-soft">轮到你啦！</span>}
            </div>
            <div className="hand-tray flex flex-wrap gap-2">
              {snap.myHand.length === 0 ? (
                <span className="text-sm font-bold text-ink-soft">等待发牌中 ~</span>
              ) : (
                snap.myHand.map((card) => (
                  <UnoCard key={card.id} card={card} size="md"
                    playable={playableHand.has(card.id)}
                    onClick={playableHand.has(card.id) ? () => handlePlay(card.id) : undefined}
                  />
                ))
              )}
            </div>
            <div className="hand-actions mt-4 flex flex-wrap gap-3">
              <button className="btn-cute bg-grape text-xs" disabled={!myTurn} onClick={() => void send({ type: "draw_card" })}>
                摸 1 张并结束回合
              </button>
              {canCallUno && (
                <button className="btn-cute bg-sakura text-sm" onClick={() => void send({ type: "call_uno" })}>
                  拍下 UNO！
                </button>
              )}
            </div>
          </section>
        </div>

        <aside className="chat-panel panel-cute flex h-[620px] flex-col p-4">
          <div className="chat-head mb-3 flex items-center justify-between">
            <h2 className="text-sm font-black">聊天 & 表情</h2>
            <button className="btn-soft text-xs" onClick={() => setShowStickers((v) => !v)}>
              <Smile size={14} /> 全服表情
            </button>
          </div>
          {showStickers && (
            <div className="sticker-grid mb-3 grid max-h-40 grid-cols-4 gap-1.5 overflow-y-auto rounded-2xl bg-cream p-2">
              {snap.stickers.map((s) => (
                <button key={s.id} className="rounded-xl border-2 border-white p-1 text-xs font-bold hover:scale-105"
                  style={{ backgroundColor: s.bgColor }} title={s.name}
                  onClick={() => { void send({ type: "send_sticker", stickerId: s.id }); setShowStickers(false); }}>
                  {s.imageUrl ? <img src={s.imageUrl} alt={s.name} className="h-8 w-full object-contain" /> : <div className="truncate">{s.emoji}</div>}
                </button>
              ))}
            </div>
          )}
          <div className="chat-list flex-1 space-y-2 overflow-y-auto rounded-2xl bg-cream p-3">
            {snap.chat.length === 0 && <p className="text-center text-xs font-bold text-ink-soft">来打个招呼吧 ~</p>}
            {snap.chat.map((m) => (
              <div key={m.id} className={`text-xs ${m.playerId === snap.myId ? "text-right" : ""}`}>
                <span className="font-black text-ink-soft">{m.name}：</span>
                {m.kind === "sticker" ? (
                  <span className="inline-block rounded-xl bg-sakura-soft px-2 py-1 font-bold">{m.content}</span>
                ) : <span className="font-semibold">{m.content}</span>}
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>
          <form className="chat-form mt-3 flex gap-2" onSubmit={(e) => {
            e.preventDefault();
            if (!chatText.trim()) return;
            void send({ type: "chat", content: chatText });
            setChatText("");
          }}>
            <input className="input-cute" value={chatText} maxLength={120} onChange={(e) => setChatText(e.target.value)} placeholder="说点什么..." />
            <button className="btn-cute bg-sky px-3" type="submit"><Send size={15} /></button>
          </form>
        </aside>
      </div>

      {pendingWild && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
          <div className="panel-cute w-full max-w-sm p-6 text-center animate-pop">
            <h3 className="mb-3 text-lg font-black">选择一个颜色 ✦</h3>
            <div className="flex justify-center gap-3">
              {COLORS.map((c) => (
                <button key={c} className="h-12 w-12 rounded-2xl border-4 border-white shadow-card"
                  style={{ backgroundColor: COLOR_HEX[c] }} onClick={() => handlePlay(pendingWild, c)} />
              ))}
            </div>
            <button className="btn-soft mt-4 text-xs" onClick={() => setPendingWild(null)}>取消</button>
          </div>
        </div>
      )}
    </main>
  );
}
