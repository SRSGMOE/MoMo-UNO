import type { Metadata, Viewport } from "next";
import "./globals.css";
import { OrientationGate } from "@/components/OrientationGate";

export const metadata: Metadata = {
  title: "MoMo UNO · 可爱风多人联机卡牌",
  description: "原创二次元可爱风 UNO 卡牌游戏，支持普通/聚会房间、UNO 审判、全服表情包与管理员后台。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen font-sans antialiased">
        <OrientationGate>{children}</OrientationGate>
      </body>
    </html>
  );
}
