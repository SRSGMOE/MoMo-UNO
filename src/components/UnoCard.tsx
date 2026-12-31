"use client";

import clsx from "clsx";
import type { CSSProperties } from "react";
import type { Card, CardColor } from "@/lib/types";

export const COLOR_HEX: Record<CardColor, string> = {
  red: "#FF6B8B",
  yellow: "#FFC84A",
  blue: "#5FB8FF",
  green: "#5BD6A8",
  wild: "#9B8CFF",
};

/** 与卡面同色系的深色，用于白色椭圆内的符号，保证对比度 */
export const COLOR_DEEP: Record<CardColor, string> = {
  red: "#D93A69",
  yellow: "#B07410",
  blue: "#2479C9",
  green: "#1B9470",
  wild: "#6A55E0",
};

const VALUE_LABEL: Record<string, string> = {
  skip: "⊘",
  reverse: "⇄",
  draw2: "+2",
  roulette: "☠",
  wild: "✦",
  wild4: "+4",
};

const SIZES = {
  sm: { box: "w-11 h-16 rounded-xl", glyph: "text-[15px]", corner: "text-[8px]" },
  md: { box: "w-14 h-20 rounded-[14px]", glyph: "text-[19px]", corner: "text-[9px]" },
  lg: { box: "w-20 h-28 rounded-[18px]", glyph: "text-[28px]", corner: "text-[11px]" },
  xl: { box: "w-[92px] h-[128px] rounded-[20px]", glyph: "text-[32px]", corner: "text-[12px]" },
  hand: { box: "hand-card rounded-[14px]", glyph: "hand-glyph", corner: "text-[9px]" },
} as const;

export type UnoCardSize = keyof typeof SIZES;

export function UnoCard({
  card,
  size = "md",
  playable = false,
  selected = false,
  locked = false,
  onClick,
  onDoubleClick,
  className,
  style,
}: {
  card: Card;
  size?: UnoCardSize;
  /** 当前回合可打出：上浮高亮 */
  playable?: boolean;
  /** 已被选中（等待点击「出牌」） */
  selected?: boolean;
  /** 轮到自己但不可打出：降低饱和度区分 */
  locked?: boolean;
  onClick?: () => void;
  onDoubleClick?: () => void;
  className?: string;
  style?: CSSProperties;
}) {
  const label = VALUE_LABEL[card.value] ?? card.value;
  const isWild = card.color === "wild";
  const cornerColor = card.color === "yellow" ? "#7A4A08" : "#FFFFFF";
  const bg = isWild
    ? "conic-gradient(from 45deg, #FF6B8B 0 25%, #FFC84A 0 50%, #5BD6A8 0 75%, #5FB8FF 0)"
    : COLOR_HEX[card.color];

  return (
    <button
      type="button"
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      disabled={!onClick}
      data-color={card.color}
      data-selected={selected ? "true" : undefined}
      className={clsx(
        "uno-card relative shrink-0 select-none border-[3px] border-white text-white transition-all duration-150",
        SIZES[size].box,
        playable && "is-playable cursor-pointer",
        locked && "is-locked",
        selected && "is-selected",
        !onClick && "cursor-default",
        className,
      )}
      style={{ background: bg, ...style }}
      aria-label={`${card.color} ${card.value}`}
      aria-pressed={selected || undefined}
    >
      <span className="card-gloss pointer-events-none absolute inset-0" aria-hidden="true" />
      <span className={clsx("card-face", isWild && "is-wild")} aria-hidden="true">
        <span className="card-oval">
          <span
            className={clsx("card-glyph font-black leading-none", SIZES[size].glyph)}
            style={{ color: COLOR_DEEP[card.color] }}
          >
            {label}
          </span>
        </span>
        <span className={clsx("card-corner card-corner-tl", SIZES[size].corner)} style={{ color: cornerColor }}>
          {label}
        </span>
        <span className={clsx("card-corner card-corner-br", SIZES[size].corner)} style={{ color: cornerColor }}>
          {label}
        </span>
      </span>
    </button>
  );
}

export function CardBack({
  size = "md",
  className,
  style,
}: {
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
  style?: CSSProperties;
}) {
  const box = size === "sm"
    ? "w-11 h-16 rounded-xl"
    : size === "xl"
      ? "w-[92px] h-[128px] rounded-[20px]"
      : size === "lg"
        ? "w-20 h-28 rounded-[18px]"
        : "w-14 h-20 rounded-[14px]";
  const starSize = size === "sm" ? 12 : size === "xl" ? 26 : size === "lg" ? 24 : 16;
  return (
    <div className={clsx("uno-card card-back relative shrink-0 border-[3px] border-white", box, className)} style={style} aria-hidden="true">
      <span className="card-back-frame">
        <span className="card-back-star" style={{ fontSize: starSize }}>✦</span>
      </span>
    </div>
  );
}
