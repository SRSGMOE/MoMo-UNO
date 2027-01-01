"use client";

import clsx from "clsx";
import type { CSSProperties } from "react";
import { Crown, UserX } from "lucide-react";
import type { RoomStatus } from "@/lib/types";
import type { SeatSlot } from "./table-fx";
import type { BubbleItem, SeatEffect } from "./useTableFx";

export interface SeatPlayerView {
  id: string;
  name: string;
  avatar: string;
  seat: number;
  cardCount: number;
  score: number;
  isHost: boolean;
  ready: boolean;
  unoCalled: boolean;
  restricted: boolean;
}

const RING_R = 29;
const RING_C = 2 * Math.PI * RING_R;

function sx(vars: Record<string, string | number>): CSSProperties {
  return vars as CSSProperties;
}

export function TableSeat({
  slot,
  player,
  status,
  isTurn,
  remainingMs,
  totalMs,
  unoWindow,
  bubble,
  effects,
  canKick,
  onKick,
}: {
  slot: SeatSlot;
  player: SeatPlayerView;
  status: RoomStatus;
  isTurn: boolean;
  remainingMs: number;
  totalMs: number;
  unoWindow: boolean;
  bubble?: BubbleItem;
  effects: SeatEffect[];
  canKick: boolean;
  onKick?: () => void;
}) {
  const frac = isTurn && totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;
  const low = isTurn && remainingMs <= 3000;
  const bob = [...effects].reverse().find((e) => e.kind === "hit" || e.kind === "winner" || e.kind === "uno" || e.kind === "judge");
  const stamps = effects.filter((e) => e.kind === "skip" || e.kind === "judge");
  const bubbleBg = bubble?.kind === "sticker" ? bubble.sticker?.bgColor ?? "#FFF4D6" : "#FFFFFF";

  return (
    <div
      className={clsx("table-seat", slot.isMe && "is-me", isTurn && "is-turn", bubble?.kind === "sticker" && "has-sticker")}
      data-bubble={slot.bubbleSide}
      data-order={slot.orderIndex}
      style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
    >
      {bubble && (
        <div
          key={bubble.key}
          className={clsx("seat-bubble", bubble.kind === "sticker" && "is-sticker")}
          style={sx({ "--bubble-bg": bubbleBg })}
          role="status"
          aria-live="polite"
        >
          {bubble.kind === "sticker" && bubble.sticker ? (
            bubble.sticker.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={bubble.sticker.imageUrl} alt={bubble.sticker.name} className="seat-sticker-img" />
            ) : (
              <span className="seat-sticker-text">{bubble.sticker.emoji}</span>
            )
          ) : (
            <span className="seat-bubble-text">{bubble.text}</span>
          )}
          <i className="seat-bubble-tail" aria-hidden="true" />
        </div>
      )}

      {stamps.map((stamp) => (
        <span
          key={stamp.id}
          className={clsx("seat-stamp", `stamp-${stamp.kind}`)}
          style={sx({ animationDelay: `${stamp.delay}ms`, animationDuration: `${stamp.duration}ms` })}
          aria-hidden="true"
        >
          {stamp.kind === "judge" ? "审判!" : stamp.label ?? "跳过!"}
        </span>
      ))}

      <div
        key={bob?.id ?? "idle"}
        className={clsx("seat-bob", bob && `bob-${bob.kind}`)}
        style={bob ? sx({ animationDelay: `${bob.delay}ms`, animationDuration: `${bob.duration}ms` }) : undefined}
      >
        <div
          className={clsx(
            "seat-avatar",
            isTurn && "is-turn",
            low && "is-low",
            unoWindow && "is-uno-window",
            status === "playing" && player.cardCount === 1 && "is-one-left",
          )}
          data-fx-seat={player.id}
          role="img"
          aria-label={`${player.name} 的头像，剩 ${player.cardCount} 张牌`}
        >
          <span className="seat-avatar-face" aria-hidden="true">{player.avatar}</span>
          {isTurn && (
            <svg className="seat-ring" viewBox="0 0 64 64" aria-hidden="true">
              <circle cx="32" cy="32" r={RING_R} className="seat-ring-track" />
              <circle
                cx="32"
                cy="32"
                r={RING_R}
                className="seat-ring-bar"
                strokeDasharray={RING_C}
                strokeDashoffset={RING_C * (1 - frac)}
              />
            </svg>
          )}
          {player.isHost && (
            <span className="seat-crown" title="房主">
              <Crown size={11} />
            </span>
          )}
        </div>
        {/* 牌数徽章挂在头像容器外（.seat-bob 层），贴着头像右下角外侧 */}
        <span
          key={`cnt-${player.cardCount}`}
          className={clsx("seat-count", status === "playing" && player.cardCount <= 2 && "is-low")}
          title={`剩 ${player.cardCount} 张牌`}
        >
          <i className="seat-count-icon" aria-hidden="true" />
          {player.cardCount}
        </span>
      </div>

      <div className="seat-name">
        <span className="seat-name-text">{player.name}</span>
        {slot.isMe && <em>你</em>}
      </div>

      {(player.unoCalled || player.restricted || unoWindow || (status === "playing" && player.cardCount === 1)
        || (status === "waiting" && !player.isHost && player.ready)) && (
        <div className="seat-badges">
          {status === "waiting" && !player.isHost && player.ready && (
            <span className="seat-badge badge-ready">已准备</span>
          )}
          {player.unoCalled && <span className="seat-badge badge-uno">UNO</span>}
          {!player.unoCalled && status === "playing" && player.cardCount === 1 && (
            <span className="seat-badge badge-danger">1 张</span>
          )}
          {player.restricted && <span className="seat-badge badge-restricted">5s 受限</span>}
          {unoWindow && <span className="seat-badge badge-window">UNO 窗口</span>}
        </div>
      )}

      {canKick && onKick && (
        <button type="button" className="seat-kick" onClick={onKick}>
          <UserX size={11} /> 请出
        </button>
      )}
    </div>
  );
}
