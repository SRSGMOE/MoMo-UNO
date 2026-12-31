"use client";

import clsx from "clsx";
import type { CSSProperties } from "react";
import { COLOR_HEX, UnoCard } from "@/components/UnoCard";
import type { FxBanner, FxVisual } from "./useTableFx";

function sx(vars: Record<string, string | number>): CSSProperties {
  return vars as CSSProperties;
}

export function FxLayer({ visuals, banner }: { visuals: FxVisual[]; banner: FxBanner | null }) {
  return (
    <div className="fx-layer pointer-events-none absolute inset-0 z-40 overflow-hidden" aria-hidden="true" inert>
      {visuals.map((v) => {
        switch (v.type) {
          case "fly":
            return (
              <span
                key={v.id}
                className="fx-fly"
                style={sx({
                  left: `${v.x}px`,
                  top: `${v.y}px`,
                  animationDelay: `${v.delay}ms`,
                  animationDuration: `${v.duration}ms`,
                  "--fx-dx": `${v.dx}px`,
                  "--fx-dy": `${v.dy}px`,
                  "--fx-spin": `${v.spin}deg`,
                })}
              >
                <UnoCard card={v.card} size="lg" />
              </span>
            );
          case "chip":
            return (
              <span
                key={v.id}
                className="fx-chip"
                data-variant={v.variant % 3}
                style={sx({
                  left: `${v.x}px`,
                  top: `${v.y}px`,
                  animationDelay: `${v.delay}ms`,
                  animationDuration: `${v.duration}ms`,
                  "--fx-dx": `${v.dx}px`,
                  "--fx-dy": `${v.dy}px`,
                  "--fx-spin": `${(v.variant % 2 ? 1 : -1) * (160 + v.variant * 24)}deg`,
                })}
              >
                <span className="fx-chip-face">✦</span>
              </span>
            );
          case "confetti":
            return (
              <span
                key={v.id}
                className={clsx("fx-confetti", `shape-${v.shape}`)}
                style={sx({
                  left: `${v.x}px`,
                  top: `${v.y}px`,
                  background: v.color,
                  animationDelay: `${v.delay}ms`,
                  animationDuration: `${v.duration}ms`,
                  "--fx-dx": `${v.dx}px`,
                  "--fx-dy": `${v.dy}px`,
                  "--fx-rot": `${v.rot}deg`,
                })}
              />
            );
          case "float":
            return (
              <span
                key={v.id}
                className={clsx("fx-float", `tone-${v.tone}`, `size-${v.size}`)}
                style={sx({
                  left: `${v.x}px`,
                  top: `${v.y}px`,
                  animationDelay: `${v.delay}ms`,
                  animationDuration: `${v.duration}ms`,
                })}
              >
                {v.text}
              </span>
            );
          case "splash":
            return (
              <span
                key={v.id}
                className="fx-splash"
                style={sx({
                  left: `${v.x}px`,
                  top: `${v.y}px`,
                  "--splash": COLOR_HEX[v.color],
                  animationDelay: `${v.delay}ms`,
                  animationDuration: `${v.duration}ms`,
                })}
              >
                <span className="fx-splash-core" />
              </span>
            );
          case "ring":
            return (
              <span
                key={v.id}
                className="fx-ring"
                style={sx({
                  left: `${v.x}px`,
                  top: `${v.y}px`,
                  "--ring": v.color,
                  animationDelay: `${v.delay}ms`,
                  animationDuration: `${v.duration}ms`,
                })}
              />
            );
          default:
            return null;
        }
      })}
      {banner && (
        <div
          key={banner.key}
          className={clsx("fx-banner", `tone-${banner.tone}`)}
          style={sx({
            animationDelay: `${banner.delay}ms`,
            animationDuration: `${banner.duration}ms`,
          })}
        >
          <span>{banner.text}</span>
        </div>
      )}
    </div>
  );
}
