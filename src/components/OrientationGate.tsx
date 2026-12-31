"use client";

import { useEffect, useState } from "react";
import { Mascot } from "@/components/Mascot";

type LayoutMode = "desktop" | "landscape" | "portrait-prompt";

/**
 * 设备方向网关：
 * - 电脑浏览器：始终常规响应式显示，不触发旋转引导
 * - 平板 / 手机竖屏：展示「请旋转至横屏」引导，不使用 viewport/transform 强制缩放
 * - 平板 / 手机横屏：启用 layout-landscape 紧凑横屏布局
 */
export function OrientationGate({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<LayoutMode>("desktop");
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const evaluate = () => {
      const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
      const mobileUA = /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(navigator.userAgent);
      const touchDevice = coarsePointer || mobileUA;
      const portrait = window.innerHeight > window.innerWidth;
      const compactScreen = window.innerWidth <= 1180;

      if (!touchDevice) {
        setMode("desktop");
        return;
      }
      if (portrait && !dismissed) {
        setMode("portrait-prompt");
      } else if (compactScreen) {
        setMode("landscape");
      } else {
        setMode("desktop");
      }
    };

    evaluate();
    window.addEventListener("resize", evaluate);
    window.addEventListener("orientationchange", evaluate);
    return () => {
      window.removeEventListener("resize", evaluate);
      window.removeEventListener("orientationchange", evaluate);
    };
  }, [dismissed]);

  useEffect(() => {
    document.body.classList.toggle("rotate-prompt", mode === "portrait-prompt");
    return () => document.body.classList.remove("rotate-prompt");
  }, [mode]);

  const showPrompt = mode === "portrait-prompt";

  return (
    <>
      <div className={mode === "landscape" ? "app-shell layout-landscape" : "app-shell"} data-layout={mode}>
        {children}
      </div>

      {showPrompt && (
        <div className="rotate-overlay" role="dialog" aria-modal="true" aria-label="请旋转设备至横屏">
          <div className="panel-cute w-full max-w-sm rotate-card">
            <Mascot size={84} mood="surprise" className="mx-auto" />
            <h2 className="mt-3 text-xl font-black text-ink">把设备横过来玩吧 ✦</h2>
            <p className="mt-2 text-xs font-bold leading-relaxed text-ink-soft">
              MoMo UNO 的牌桌、手牌与聊天栏为横屏设计。<br />
              旋转设备即可获得完整牌桌视野，不会把画面强行缩小哦 ~
            </p>
            <div className="rotate-illustration" aria-hidden="true">
              <svg viewBox="0 0 160 130" className="h-28 w-36">
                <rect x="50" y="12" width="44" height="76" rx="9" fill="#FFF9F2" stroke="#4A3F5C" strokeWidth="3.5" />
                <rect x="58" y="20" width="28" height="54" rx="4" fill="#FFE4EE" />
                <circle cx="72" cy="82" r="3" fill="#4A3F5C" />
                <path d="M126 46 Q140 62 126 82" fill="none" stroke="#FF8FB1" strokeWidth="4" strokeLinecap="round" />
                <path d="M120 76 L126 84 L133 76" fill="none" stroke="#FF8FB1" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
                <text x="16" y="118" fontSize="13" fontWeight="900" fill="#4A3F5C">横屏 · 全视野</text>
              </svg>
            </div>
            <button
              type="button"
              className="btn-soft mt-1 w-full text-xs"
              onClick={() => setDismissed(true)}
            >
              设备无法旋转？仍要以竖屏浏览
            </button>
          </div>
        </div>
      )}
    </>
  );
}
