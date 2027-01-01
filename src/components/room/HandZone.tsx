"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { Card, RoomStatus } from "@/lib/types";
import { UnoCard } from "@/components/UnoCard";

interface HandZoneProps {
  hand: Card[];
  playableHand: Set<string>;
  myTurn: boolean;
  selectedCardId: string | null;
  status: RoomStatus;
  dealSignal: number;
  onSelect: (cardId: string) => void;
  onQuickPlay: (cardId: string) => void;
}

/**
 * 手牌区：卡牌放大一倍后以重叠方式横向排开。
 * 可用宽度限制在“自己头像右缘 ~ 右侧发言按钮左缘”之间；牌数变多时自动加大重叠，
 * 但每张牌至少露出左侧牌号 / 颜色区域，保证不遮挡识别。
 */
export function HandZone({
  hand,
  playableHand,
  myTurn,
  selectedCardId,
  status,
  dealSignal,
  onSelect,
  onQuickPlay,
}: HandZoneProps) {
  const trayRef = useRef<HTMLDivElement>(null);
  const [overlap, setOverlap] = useState<number | null>(null);

  useLayoutEffect(() => {
    const tray = trayRef.current;
    if (!tray) return;
    const measure = () => {
      const first = tray.querySelector<HTMLElement>(".uno-card");
      // 用 offsetWidth 取布局宽度：发牌动画带 scale 变换时 getBoundingClientRect 会量到动画中的尺寸
      const cardW = first?.offsetWidth ?? 0;
      if (cardW <= 0) return;
      const cs = window.getComputedStyle(tray);
      const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const avail = tray.clientWidth - padX;
      const count = hand.length;
      if (count <= 1) {
        setOverlap(null);
        return;
      }
      // 至少露出的宽度：足够放下左上角牌号与颜色条（约为牌宽的 34%，上限 46px、下限 24px）
      const minVisible = Math.max(24, Math.min(46, cardW * 0.34));
      const fitStep = (avail - cardW) / (count - 1);
      const step = Math.max(minVisible, Math.min(cardW, fitStep));
      setOverlap((prev) => {
        const next = step - cardW;
        return prev !== null && Math.abs(prev - next) < 0.5 ? prev : next;
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(tray);
    window.addEventListener("resize", measure);
    const raf = requestAnimationFrame(measure);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [hand.length]);

  return (
    <section className="hand-zone" aria-label="我的手牌">
      <div key={dealSignal} className="hand-tray" ref={trayRef}>
        {hand.length === 0 ? (
          <span className="hand-empty">
            {status === "waiting" ? "发牌后手牌会出现在这里 ~" : "没有手牌"}
          </span>
        ) : (
          hand.map((card, index) => {
            const canPlayThis = playableHand.has(card.id);
            return (
              <UnoCard
                key={card.id}
                card={card}
                size="hand"
                playable={canPlayThis}
                locked={myTurn && !canPlayThis}
                selected={selectedCardId === card.id}
                onClick={canPlayThis ? () => onSelect(card.id) : undefined}
                onDoubleClick={canPlayThis ? () => onQuickPlay(card.id) : undefined}
                style={index === 0 || overlap === null ? undefined : { marginLeft: `${overlap}px` }}
              />
            );
          })
        )}
      </div>
    </section>
  );
}
