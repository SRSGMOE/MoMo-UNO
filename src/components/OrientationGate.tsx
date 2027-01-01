"use client";

import { useEffect, useState } from "react";

type LayoutMode = "desktop" | "landscape" | "forced-landscape";

/**
 * 设备方向网关：
 * - 电脑浏览器：始终常规响应式显示，不触发旋转
 * - 平板 / 手机横屏：启用 layout-landscape 紧凑横屏布局
 * - 平板 / 手机竖屏：不再提示用户手动旋转，而是自动把整个界面顺时针旋转 90° 强制以横屏样式呈现
 *   （浏览器支持时还会尝试调用 Screen Orientation API 锁定横屏，失败时由 CSS 旋转兜底）
 */
export function OrientationGate({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<LayoutMode>("desktop");

  useEffect(() => {
    const evaluate = () => {
      const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
      const mobileUA = /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(navigator.userAgent);
      const touchDevice = coarsePointer || mobileUA;
      if (!touchDevice) {
        setMode("desktop");
        return;
      }
      const portrait = window.innerHeight > window.innerWidth;
      setMode(portrait ? "forced-landscape" : "landscape");
    };

    evaluate();
    window.addEventListener("resize", evaluate);
    window.addEventListener("orientationchange", evaluate);

    // 尽力尝试锁定系统横屏（通常需要全屏权限，失败不影响 CSS 强制横屏）
    try {
      const orientation = window.screen?.orientation as
        | (ScreenOrientation & { lock?: (orientation: string) => Promise<void> })
        | undefined;
      orientation?.lock?.("landscape").catch(() => { /* 由 CSS 旋转兜底 */ });
    } catch { /* 忽略不支持的浏览器 */ }

    return () => {
      window.removeEventListener("resize", evaluate);
      window.removeEventListener("orientationchange", evaluate);
    };
  }, []);

  useEffect(() => {
    document.body.classList.toggle("force-landscape", mode === "forced-landscape");
    return () => document.body.classList.remove("force-landscape");
  }, [mode]);

  const isLandscape = mode !== "desktop";

  return (
    <div
      className={isLandscape ? "app-shell layout-landscape" : "app-shell"}
      data-layout={isLandscape ? "landscape" : "desktop"}
    >
      {children}
    </div>
  );
}
