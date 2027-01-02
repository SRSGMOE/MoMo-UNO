"use client";

import { useMemo, type CSSProperties, type ReactNode, type RefObject } from "react";
import clsx from "clsx";
import { Check, Copy, Link2, Lock, Play, Sparkles } from "lucide-react";
import type { Card, CardColor, PersonalSnapshot } from "@/lib/types";
import { CardBack, COLOR_HEX, UnoCard } from "@/components/UnoCard";
import { Mascot } from "@/components/Mascot";
import { FxLayer } from "./FxLayer";
import { TableSeat } from "./TableSeat";
import { cardFullLabel, layoutFixedSeats, layoutSeats, type SeatSlot } from "./table-fx";
import type { BubbleItem, EffectShowcase, ExitNotice, FxBanner, FxVisual, SeatEffect } from "./useTableFx";

function sx(vars: Record<string, string | number>): CSSProperties {
  return vars as CSSProperties;
}

/** 弃牌堆可见叠层：张数越多，压在下方的牌露出的层数越多（1~5 层） */
function discardUnderLayers(count: number): number {
  if (count <= 1) return 0;
  if (count <= 3) return 1;
  if (count <= 6) return 2;
  if (count <= 10) return 3;
  if (count <= 16) return 4;
  return 5;
}

/**
 * 回合指针统一放在当前回合玩家头像的右上角：
 * 只负责把指针锚到座位坐标上，具体偏移交给 CSS（--turn-pointer-x / -y）。
 */
function pointerVars(slot: SeatSlot): CSSProperties {
  return sx({ left: `${slot.x}%`, top: `${slot.y}%` });
}

/** 指向当前回合玩家的可爱大指针（统一位于头像右上角，默认朝下，带跳动） */
function TurnPointer({ slot }: { slot: SeatSlot }) {
  return (
    <div className="turn-pointer" style={pointerVars(slot)} aria-hidden="true">
      <span className="turn-pointer-bob">
        <svg viewBox="0 0 64 72" className="turn-pointer-svg">
          <path
            d="M32 68 C 28.5 57 9 45 9 27.5 A 23 23 0 1 1 55 27.5 C 55 45 35.5 57 32 68 Z"
            fill="#FFD66B" stroke="#4A3F5C" strokeWidth="3.6" strokeLinejoin="round"
          />
          <ellipse cx="24" cy="16.5" rx="7" ry="4.5" fill="#fff" opacity="0.5" transform="rotate(-24 24 16.5)" />
          <circle cx="23.5" cy="27" r="3.2" fill="#4A3F5C" />
          <circle cx="41.5" cy="27" r="3.2" fill="#4A3F5C" />
          <circle cx="22.4" cy="25.8" r="1" fill="#fff" />
          <circle cx="40.4" cy="25.8" r="1" fill="#fff" />
          <path d="M27.5 33.5 Q32.5 38.5 37.5 33.5" fill="none" stroke="#4A3F5C" strokeWidth="3" strokeLinecap="round" />
          <circle cx="14.5" cy="35.5" r="4.2" fill="#FF8FB1" opacity="0.65" />
          <circle cx="50.5" cy="35.5" r="4.2" fill="#FF8FB1" opacity="0.65" />
        </svg>
      </span>
    </div>
  );
}

export function TableStage({
  stageRef,
  snap,
  nowMs,
  remainingMs,
  bubbles,
  fxList,
  banner,
  seatFx,
  heldTop,
  dirFlip,
  deckWiggle,
  canKick,
  showcase,
  exitNotice,
  onStart,
  onToggleReady,
  onCopyCode,
  onCopy,
  onPassword,
  onDraw,
  onKick,
  children,
}: {
  stageRef: RefObject<HTMLDivElement | null>;
  snap: PersonalSnapshot;
  nowMs: number;
  remainingMs: number;
  bubbles: Record<string, BubbleItem>;
  fxList: FxVisual[];
  banner: FxBanner | null;
  seatFx: Record<string, SeatEffect[]>;
  heldTop: Card | null | undefined;
  dirFlip: number;
  deckWiggle: number;
  canKick: boolean;
  showcase: EffectShowcase | null;
  exitNotice: ExitNotice | null;
  onStart: () => void;
  onToggleReady: () => void;
  onCopyCode: () => void;
  onCopy: () => void;
  onPassword: () => void;
  onDraw: () => void;
  onKick: (player: { id: string; name: string; avatar: string }) => void;
  /** 桌布上的操作区：出牌 / 跳过 / UNO 按钮行、表情 / 发言、手牌区、聊天与表情面板 */
  children?: ReactNode;
}) {
  const slots = useMemo(() => {
    const ids = snap.players.map((p) => p.id);
    // 普通四人桌：固定 4 个座位槽，空位保留；聚会房 5~8 人沿用自适应弧线排布
    return snap.maxPlayers <= 4 ? layoutFixedSeats(ids, snap.myId, 4) : layoutSeats(ids, snap.myId);
  }, [snap.players, snap.myId, snap.maxPlayers]);
  const playerById = useMemo(() => new Map(snap.players.map((p) => [p.id, p])), [snap.players]);
  /** 回合计时正式生效（1 秒缓冲 / 功能牌展示锁结束，且未暂停）才把回合交给下一位 */
  const turnActive = snap.status === "playing" && !snap.paused && nowMs >= (snap.turnStartsAt ?? 0);
  const myTurn = Boolean(snap.myId && snap.currentTurnPlayerId === snap.myId && turnActive);
  const isHost = snap.myId === snap.hostId;
  const unoWindow = snap.unoWindow && !snap.unoWindow.resolved ? snap.unoWindow : null;
  const turnSlot = turnActive
    ? slots.find((slot) => slot.playerId === snap.currentTurnPlayerId) ?? null
    : null;

  const displayTop = heldTop !== undefined ? heldTop : snap.topCard;
  // 飞牌途中（弃牌堆还停在上一张牌）不提前透露新牌指定的颜色与叠层
  const heldIsLatest = heldTop === undefined || (heldTop !== null && heldTop.id === snap.topCard?.id);
  const flying = heldTop !== undefined && !heldIsLatest;
  const shownPending = snap.pendingColor && heldIsLatest ? snap.pendingColor : null;
  const effectiveColor: CardColor | null = shownPending
    ?? (displayTop && displayTop.color !== "wild" && displayTop.color ? displayTop.color : null);
  const rotorColor = COLOR_HEX[effectiveColor ?? "wild"];
  const discardCount = Math.max(0, snap.discardCount ?? (snap.topCard ? 1 : 0));
  const shownDiscardCount = Math.max(0, discardCount - (flying ? 1 : 0));
  const underLayers = discardUnderLayers(shownDiscardCount);

  const finishEvent = useMemo(() => {
    const events = snap.recentEvents ?? [];
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i];
      if (e.type === "finish") {
        return snap.tableStartedAt && e.createdAt >= snap.tableStartedAt - 1000 ? e : null;
      }
      if (e.type === "table_expired") return null;
    }
    return null;
  }, [snap.recentEvents, snap.tableStartedAt]);
  const winner = finishEvent?.playerId ? playerById.get(finishEvent.playerId) ?? null : null;
  const ranked = useMemo(() => [...snap.players].sort((a, b) => b.score - a.score), [snap.players]);

  const minPlayers = snap.type === "party" ? 5 : 2;
  const need = Math.max(0, minPlayers - snap.playerCount);
  const me = snap.players.find((p) => p.id === snap.myId) ?? null;
  const myReady = Boolean(me && !isHost && me.ready);
  const others = snap.players.filter((p) => p.id !== snap.hostId);
  const unreadyOthers = others.filter((p) => !p.ready);
  const allReady = others.length > 0 && unreadyOthers.length === 0;
  const canStart = isHost && need === 0 && allReady;
  const lowTime = snap.status === "playing" && turnActive && remainingMs <= 3000;
  void nowMs;

  const showcaseSelf = Boolean(showcase && showcase.targetId === snap.myId);
  const showcaseSlot = showcase && !showcaseSelf
    ? slots.find((slot) => slot.playerId === showcase.targetId) ?? null
    : null;

  return (
    <div
      ref={stageRef}
      className="table-stage"
      data-status={snap.status}
      data-direction={snap.direction}
      data-turn={myTurn ? "me" : snap.currentTurnPlayerId ?? "none"}
    >
      <div className="table-felt" aria-hidden="true">
        <span className="felt-stitch" />
        <span className="felt-pattern" />
        <span className="felt-watermark">MoMo UNO</span>
        <span className="felt-spark felt-spark-1">✦</span>
        <span className="felt-spark felt-spark-2">✦</span>
        <span className="felt-spark felt-spark-3">✦</span>
        <span className="felt-spark felt-spark-4">✦</span>
      </div>

      <div className="table-center">
        <button
          type="button"
          className={clsx("pile pile-draw", myTurn && "is-active")}
          disabled={!myTurn}
          onClick={myTurn ? onDraw : undefined}
          aria-label="摸牌堆：轮到你时点击可摸 1 张并结束回合"
          title="摸牌堆"
        >
          <span key={deckWiggle} className={clsx("pile-stack", deckWiggle > 0 && "is-wiggling")} data-fx-pile="deck">
            <CardBack size="xl" className="pile-back pile-back-3" />
            <CardBack size="xl" className="pile-back pile-back-2" />
            <CardBack size="xl" className="pile-back pile-back-1" />
          </span>
        </button>

        <div className="dir-rotor" key={dirFlip} data-dir={snap.direction} style={sx({ "--rotor": rotorColor })} role="img"
          aria-label={snap.direction === 1 ? "出牌方向：顺时针" : "出牌方向：逆时针"}>
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <g className="rotor-spin">
              <circle cx="32" cy="32" r="27" className="rotor-dash" />
              <path d="M13.2 47.7 A24.5 24.5 0 1 1 50.8 47.7" className="rotor-arc" />
              <path d="M57.7 45 L50.8 47.7 L52.3 40.5" className="rotor-arrow" />
            </g>
            <circle cx="32" cy="32" r="17.5" className="rotor-core" />
          </svg>
          <span className="rotor-glyph" aria-hidden="true">{snap.direction === 1 ? "↻" : "↺"}</span>
        </div>

        <div className="pile pile-discard">
          <span
            className="discard-slot"
            data-fx-pile="discard"
            aria-label={displayTop ? `弃牌堆顶牌：${cardFullLabel(displayTop)}，共 ${discardCount} 张` : "弃牌堆"}
          >
            {Array.from({ length: underLayers }, (_, i) => {
              const k = underLayers - i;
              const rot = ((k * 47) % 23) - 11;
              const dx = (((k * 37) % 15) - 7) * 1.15;
              const dy = (((k * 53) % 11) - 5) * 0.9;
              return (
                <CardBack
                  key={`under-${k}`}
                  size="xl"
                  className="discard-under"
                  style={{ transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) rotate(${rot}deg)` }}
                />
              );
            })}
            {displayTop && <UnoCard key={displayTop.id} card={displayTop} size="xl" className="discard-card" />}
          </span>
        </div>
      </div>

      {turnSlot && <TurnPointer slot={turnSlot} />}

      {slots.map((slot) => {
        const player = playerById.get(slot.playerId);
        if (!player) {
          // 固定四人桌的空位占位：位置保留，等待新玩家加入
          return (
            <div
              key={`empty-seat-${slot.orderIndex}`}
              className="table-seat is-empty-seat"
              style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
              data-order={slot.orderIndex}
              aria-hidden="true"
            >
              <div className="seat-empty-avatar">＋</div>
              <div className="seat-empty-name">空位</div>
            </div>
          );
        }
        return (
          <TableSeat
            key={slot.playerId}
            slot={slot}
            player={player}
            status={snap.status}
            isTurn={turnActive && snap.currentTurnPlayerId === slot.playerId}
            remainingMs={remainingMs}
            totalMs={snap.turnDurationSec * 1000}
            unoWindow={Boolean(unoWindow && unoWindow.playerId === slot.playerId)}
            bubble={bubbles[slot.playerId]}
            effects={seatFx[slot.playerId] ?? EMPTY_EFFECTS}
            canKick={canKick && isHost && slot.playerId !== snap.myId && snap.status === "waiting"}
            onKick={slot.isMe ? undefined : () => onKick({ id: player.id, name: player.name, avatar: player.avatar })}
          />
        );
      })}

      <FxLayer visuals={fxList} banner={banner} />

      {/* 被使用功能牌的玩家：自己看到全屏大牌（手牌 1.5 倍）；其他玩家看到目标头像旁的牌面 */}
      {showcase && showcaseSelf && (
        <div key={showcase.key} className="fx-showcase-layer" aria-hidden="true">
          <div className="fx-showcase-self">
            <div className="fx-showcase-wobble">
              <UnoCard card={showcase.card} size="hand" className="fx-showcase-card is-self" />
            </div>
          </div>
        </div>
      )}
      {showcase && !showcaseSelf && showcaseSlot && (
        <div
          key={showcase.key}
          className="fx-showcase-anchor"
          style={{ left: `${showcaseSlot.x}%`, top: `${showcaseSlot.y}%` }}
          aria-hidden="true"
        >
          <div
            className="fx-showcase-near"
            style={sx({ "--near-dir": showcaseSlot.x < 60 ? 1 : -1 })}
          >
            <div className="fx-showcase-wobble">
              <UnoCard card={showcase.card} size="hand" className="fx-showcase-card is-near" />
            </div>
          </div>
        </div>
      )}

      {exitNotice && (
        <div key={exitNotice.key} className="exit-announce" role="status" aria-live="assertive">
          <span>{exitNotice.text}</span>
        </div>
      )}

      {children}

      {snap.status === "waiting" && (
        <div className="stage-overlay">
            <div className={clsx("stage-card waiting-card panel-cute", isHost ? "is-host-card" : "is-guest-card")}>
              {isHost && (
                <button
                  type="button"
                  className="btn-soft waiting-copy-code"
                  onClick={onCopyCode}
                  aria-label="复制房号"
                  title="复制房号"
                >
                  <Copy size={13} /> 复制房号
                </button>
              )}
              <div className="waiting-code-row">
              <span className="waiting-code">{snap.code}</span>
              <span className={clsx("tag-cute", snap.type === "party" ? "bg-grape-soft" : "bg-mint-soft")}>
                {snap.type === "party" ? "聚会房 5~8 人" : "普通房 2~4 人"}
              </span>
            </div>
            <p className="stage-sub">
              {need > 0
                ? `还差 ${need} 位小伙伴就能开局啦，把房间号分享给朋友吧 ~`
                : isHost
                  ? (allReady
                    ? "小伙伴到齐啦，点击开始牌局！"
                    : `还有 ${unreadyOthers.length} 位小伙伴未准备，等大家准备好再开局吧 ~`)
                  : (myReady
                    ? "你已准备，等待房主开始牌局…"
                    : "点击「准备」告诉房主你准备好啦 ~")}
            </p>
            <div className="waiting-avatars" aria-hidden="true">
              {snap.players.map((p) => {
                const ready = p.id !== snap.hostId && p.ready;
                return (
                  <span
                    key={p.id}
                    className={clsx("waiting-avatar", p.id === snap.hostId && "is-host", ready && "is-ready")}
                    title={`${p.name}${p.id === snap.hostId ? "（房主）" : ready ? "（已准备）" : "（未准备）"}`}
                  >
                    {p.avatar}
                    {ready && <i className="waiting-avatar-check">✓</i>}
                  </span>
                );
              })}
              {Array.from({ length: Math.max(0, minPlayers - snap.playerCount) }, (_, i) => (
                <span key={`empty-${i}`} className="waiting-avatar is-empty">?</span>
              ))}
            </div>
            <div className="waiting-actions">
              {isHost && (
                <button type="button" className="btn-soft text-xs" onClick={onPassword}>
                  <Lock size={14} /> {snap.hasPassword ? "修改密码" : "设置密码"}
                </button>
              )}
              {isHost && (
                <button type="button" className="btn-soft text-xs" onClick={onCopy}>
                  <Link2 size={14} /> 邀请链接
                </button>
              )}
              {isHost ? (
                <button
                  type="button"
                  className={clsx("btn-cute text-sm start-btn", canStart ? "bg-mint" : "is-locked")}
                  disabled={!canStart}
                  aria-disabled={!canStart}
                  onClick={onStart}
                >
                  <Play size={16} /> 开始牌局
                </button>
              ) : (
                myReady ? (
                  <button type="button" className="btn-soft text-xs ready-btn is-ready" onClick={onToggleReady}>
                    <Check size={14} /> 取消准备
                  </button>
                ) : (
                  <button type="button" className="btn-cute bg-sakura text-sm ready-btn" onClick={onToggleReady}>
                    <Check size={16} /> 准备
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      )}

      {snap.status === "finished" && (
        <div className="stage-overlay">
          <div className="stage-card finish-card panel-cute">
            <Mascot size={58} mood={winner ? "wink" : "surprise"} className="finish-mascot" />
            <h2 className="finish-title">
              {winner ? <><Sparkles size={16} className="inline text-lemon" /> {winner.name} 获胜！</> : "本桌已结束"}
            </h2>
            <p className="stage-sub">
              {winner && finishEvent?.amount ? `本局 +${finishEvent.amount} 分` : "本桌时长已到，可以开启下一局啦"}
            </p>
            <div className="finish-ranks">
              {ranked.map((p, idx) => (
                <div key={p.id} className={clsx("finish-rank", p.id === snap.myId && "is-me")}>
                  <span className="finish-rank-no">{idx + 1}</span>
                  <span className="finish-rank-avatar">{p.avatar}</span>
                  <span className="finish-rank-name">{p.name}</span>
                  <span className="finish-rank-score">{p.score} 分</span>
                </div>
              ))}
            </div>
            <div className="finish-actions">
              {isHost ? (
                <button
                  type="button"
                  className={clsx("btn-cute text-sm start-btn", canStart ? "bg-mint" : "is-locked")}
                  disabled={!canStart}
                  aria-disabled={!canStart}
                  onClick={onStart}
                >
                  <Play size={16} /> 再来一局
                </button>
              ) : (
                myReady ? (
                  <button type="button" className="btn-soft text-xs ready-btn is-ready" onClick={onToggleReady}>
                    <Check size={14} /> 取消准备
                  </button>
                ) : (
                  <button type="button" className="btn-cute bg-sakura text-sm ready-btn" onClick={onToggleReady}>
                    <Check size={16} /> 准备
                  </button>
                )
              )}
            </div>
            <span className="waiting-wait finish-hint">
              {isHost
                ? (allReady ? "其他玩家都已准备，点击「再来一局」重新开始" : `还有 ${unreadyOthers.length} 位玩家未准备`)
                : (myReady ? "已准备，等待房主点击「再来一局」" : "点击「准备」等待房主开启下一局")}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

const EMPTY_EFFECTS: SeatEffect[] = [];
