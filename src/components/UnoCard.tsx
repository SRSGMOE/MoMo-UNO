"use client";

import clsx from "clsx";
import type { Card, CardColor } from "@/lib/types";

export const COLOR_HEX: Record<CardColor, string> = {
  red: "#FF6B8B",
  yellow: "#FFC84A",
  blue: "#5FB8FF",
  green: "#5BD6A8",
  wild: "#9B8CFF",
};

const VALUE_LABEL: Record<string, string> = {
  skip: "⊘",
  reverse: "⇄",
  draw2: "+2",
  wild: "✦",
  wild4: "+4",
};

export function UnoCard({
  card,
  size = "md",
  playable = false,
  onClick,
  className,
}: {
  card: Card;
  size?: "sm" | "md" | "lg";
  playable?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const dims = size === "sm" ? "w-11 h-16" : size === "lg" ? "w-20 h-28" : "w-14 h-20";
  const label = VALUE_LABEL[card.value] ?? card.value;
  const isWild = card.color === "wild";

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={clsx(
        "uno-card relative shrink-0 rounded-2xl border-[3px] border-white transition-all duration-150 select-none",
        dims,
        playable ? "cursor-pointer hover:-translate-y-2 shadow-pop" : "shadow-card",
        onClick ? "" : "cursor-default",
        className,
      )}
      style={{ backgroundColor: COLOR_HEX[card.color] }}
      aria-label={`${card.color} ${card.value}`}
    >
      <div className={clsx(
        "absolute inset-1.5 flex items-center justify-center rounded-xl border-2 border-white/70",
        isWild ? "bg-white/25" : "bg-white/20",
      )}>
        <span
          className={clsx(
            "font-black leading-none drop-shadow-sm",
            size === "sm" ? "text-base" : size === "lg" ? "text-3xl" : "text-xl",
            ["red", "blue", "wild"].includes(card.color) ? "text-white" : "text-ink",
          )}
        >
          {label}
        </span>
      </div>
      <span
        className={clsx(
          "absolute bottom-1 left-1.5 font-black text-[10px]",
          ["red", "blue", "wild"].includes(card.color) ? "text-white/90" : "text-ink/80",
        )}
      >
        UNO
      </span>
    </button>
  );
}

export function CardBack({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const dims = size === "sm" ? "w-11 h-16" : size === "lg" ? "w-20 h-28" : "w-14 h-20";
  return (
    <div className={clsx("uno-card relative shrink-0 rounded-2xl border-[3px] border-white bg-grape shadow-card", dims)}>
      <div className="absolute inset-1.5 flex items-center justify-center rounded-xl border-2 border-white/60 bg-grape-soft/30">
        <span className="text-lg font-black text-white">✦</span>
      </div>
    </div>
  );
}
