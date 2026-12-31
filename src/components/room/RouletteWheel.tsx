"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import {
  ROULETTE_OUTCOMES, ROULETTE_SECTOR_DEG, ROULETTE_SPIN_MS,
  rouletteOutcomeIndex, rouletteOutcomeLabel, roulettePenalty,
  type RouletteOutcome,
} from "@/lib/roulette";
import type { RouletteState } from "@/lib/types";

const SIZE = 240;
const CX = SIZE / 2;
const CY = SIZE / 2;
const R = 108;
const LABEL_R = 70;
/** 指针每次转动至少多转的整圈数，用来制造「减速停下」的悬念 */
const EXTRA_TURNS = 5;

const SECTOR_STYLE: Record<string, { fill: string; text: string }> = {
  safe: { fill: "#8FE8C6", text: "#0F5A47" },
  "1": { fill: "#FFE08A", text: "#7A4A08" },
  "2": { fill: "#FFC17A", text: "#7A3A08" },
  "3": { fill: "#FF9DBB", text: "#7A1030" },
  "4": { fill: "#C9A6FF", text: "#3E2270" },
  "5": { fill: "#FF7C97", text: "#FFFFFF" },
};

function polar(angleDeg: number, radius: number): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: CX + radius * Math.sin(rad), y: CY - radius * Math.cos(rad) };
}

function sectorPath(centerDeg: number, radius: number): string {
  const half = ROULETTE_SECTOR_DEG / 2;
  const p0 = polar(centerDeg - half, radius);
  const p1 = polar(centerDeg + half, radius);
  return `M ${CX} ${CY} L ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} A ${radius} ${radius} 0 0 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} Z`;
}

function targetAngle(outcome: RouletteOutcome | null): number {
  return 360 * EXTRA_TURNS + rouletteOutcomeIndex(outcome) * ROULETTE_SECTOR_DEG;
}

/**
 * 俄罗斯转盘弹窗（仅对被选中的玩家展示）：
 * - 等待点击：展示盘面 + 「开始转动指针」按钮；
 * - 转动中：指针在 3 秒内减速停到服务端确定的结果扇区；
 * - 已结算：展示结果与罚摸张数，确认后关闭。
 */
export function RouletteWheel({
  roulette,
  serverNow,
  busy,
  onStart,
  onDismiss,
}: {
  roulette: RouletteState;
  serverNow: number;
  /** 点击开始后等待服务端响应中 */
  busy: boolean;
  onStart: () => void;
  onDismiss: () => void;
}) {
  const spinning = !roulette.settled && roulette.result !== null;
  const settled = roulette.settled;
  const outcome: RouletteOutcome = roulette.result ?? "safe";
  const isSafe = outcome === "safe";
  const target = targetAngle(roulette.result);
  const [angle, setAngle] = useState<number>(() => {
    // 若挂载时转盘已经结算（如刷新页面），指针直接停在结果扇区
    return settled && roulette.result !== null ? target : 0;
  });
  const [animating, setAnimating] = useState(false);
  const [duration, setDuration] = useState(ROULETTE_SPIN_MS);

  useEffect(() => {
    if (!spinning || roulette.result === null) return;
    const remaining = roulette.resolveAt ? roulette.resolveAt - serverNow : ROULETTE_SPIN_MS;
    const ms = Math.min(ROULETTE_SPIN_MS + 300, Math.max(600, remaining));
    setAnimating(false);
    setAngle(0);
    setDuration(ms);
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setAnimating(true);
        setAngle(targetAngle(roulette.result));
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
    // serverNow 仅用于计算本次转动的剩余时长，不应随每 250ms 的校时刷新重启动画
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spinning, roulette.result, roulette.resolveAt]);

  const remainingSec = Math.max(0, Math.ceil((roulette.readyDeadlineMs - serverNow) / 1000));
  const penalty = roulettePenalty(outcome);
  const label = rouletteOutcomeLabel(outcome);

  return (
    <div className="modal-mask roulette-mask" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="roulette-title"
        className={clsx(
          "roulette-card panel-cute animate-pop",
          spinning && "is-spinning",
          settled && (isSafe ? "is-safe" : "is-hit"),
        )}
      >
        <span className="roulette-kicker">☠ 俄罗斯转盘</span>
        <h3 id="roulette-title" className="roulette-title">
          {settled
            ? isSafe ? "安全！逃过一劫" : `命中 ${label}！`
            : spinning ? "命运正在转动…" : "转盘对准了你！"}
        </h3>
        <p className="roulette-sub" aria-live="polite">
          {settled
            ? isSafe
              ? "指针停在安全区，这回合什么也不会发生，安心出牌吧。"
              : `指针停在 ${label}，你被罚摸 ${penalty} 张牌。`
            : spinning
              ? "指针飞速旋转中，3 秒后揭晓结果…"
              : `${remainingSec} 秒内点击开始，6 种命运随机降临`}
        </p>

        <div className={clsx("wheel-wrap", spinning && "is-spinning", settled && "is-settled")}>
          <div className="wheel-outer">
            <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="wheel-svg" aria-hidden="true">
              <circle cx={CX} cy={CY} r={R + 2} fill="#FFFDF6" />
              {ROULETTE_OUTCOMES.map((item, i) => {
                const style = SECTOR_STYLE[String(item)] ?? SECTOR_STYLE.safe;
                const textPos = polar(i * ROULETTE_SECTOR_DEG, LABEL_R);
                const text = rouletteOutcomeLabel(item);
                const active = settled && item === outcome;
                return (
                  <g key={String(item)} className={clsx("wheel-sector", active && "is-active")}>
                    <path
                      d={sectorPath(i * ROULETTE_SECTOR_DEG, R)}
                      fill={style.fill}
                      stroke="#FFFDF6"
                      strokeWidth="3"
                      strokeLinejoin="round"
                    />
                    <text
                      x={textPos.x}
                      y={textPos.y}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill={style.text}
                      fontSize={item === "safe" ? 18 : 27}
                      fontWeight="900"
                      className="wheel-label"
                    >
                      {text}
                    </text>
                  </g>
                );
              })}
              <circle cx={CX} cy={CY} r={R} fill="none" stroke="#4A3F5C" strokeWidth="4.5" />
              {Array.from({ length: 12 }, (_, i) => {
                const dot = polar(i * 30, R - 11);
                return <circle key={i} cx={dot.x} cy={dot.y} r="2.2" fill="#FFFDF6" opacity="0.85" />;
              })}
            </svg>
          </div>

          <div
            className="wheel-needle"
            style={{
              transform: `rotate(${angle}deg)`,
              transition: animating ? `transform ${duration}ms cubic-bezier(0.15, 0.72, 0.22, 1)` : "none",
            }}
            aria-hidden="true"
          >
            <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="wheel-needle-svg">
              <line x1={CX} y1={CY} x2={CX} y2={CY - R + 42} stroke="#4A3F5C" strokeWidth="7" strokeLinecap="round" />
              <polygon
                points={`${CX},${CY - R + 2} ${CX + 13},${CY - R + 38} ${CX},${CY - R + 28} ${CX - 13},${CY - R + 38}`}
                fill="#FFD66B" stroke="#4A3F5C" strokeWidth="4" strokeLinejoin="round"
              />
              <circle cx={CX} cy={CY} r="17" fill="#FFFDF6" stroke="#4A3F5C" strokeWidth="5" />
              <circle cx={CX} cy={CY} r="5" fill="#FF6B8B" />
            </svg>
          </div>

          {settled && (
            <span className={clsx("wheel-verdict", isSafe ? "is-safe" : "is-hit")} aria-hidden="true">
              {isSafe ? "SAFE" : label}
            </span>
          )}
        </div>

        {settled ? (
          <button type="button" className={clsx("btn-cute roulette-btn", isSafe ? "bg-mint" : "bg-sakura")} onClick={onDismiss}>
            收下结果，继续出牌
          </button>
        ) : (
          <button
            type="button"
            className="btn-cute bg-sakura roulette-btn"
            disabled={spinning || busy}
            onClick={onStart}
          >
            {spinning ? "命运转动中…" : busy ? "正在开启转盘…" : "开始转动指针"}
          </button>
        )}
        <p className="roulette-tip">转盘结果：安全 / +1 / +2 / +3 / +4 / +5</p>
      </div>
    </div>
  );
}
