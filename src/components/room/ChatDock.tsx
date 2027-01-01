"use client";

import { useEffect, useRef } from "react";
import clsx from "clsx";
import { Send, X } from "lucide-react";
import type { ChatMessage, Sticker } from "@/lib/types";

export function ChatDock({
  mode,
  chat,
  stickers,
  myId,
  value,
  onChange,
  onSend,
  onSticker,
  onClose,
}: {
  mode: "chat" | "stickers";
  chat: ChatMessage[];
  stickers: Sticker[];
  myId: string;
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onSticker: (stickerId: string) => void;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (mode === "chat") inputRef.current?.focus();
  }, [mode]);

  useEffect(() => {
    if (mode !== "chat" || !listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [mode, chat.length]);

  return (
    <div
      className={clsx("chat-dock", mode === "stickers" && "is-stickers")}
      data-mode={mode}
      role="dialog"
      aria-label={mode === "chat" ? "聊天输入" : "表情"}
    >
      <i className="chat-dock-tail" aria-hidden="true" />
      <div className="chat-dock-head">
        <span className="chat-dock-title">{mode === "chat" ? "聊天" : "表情"}</span>
        {mode === "chat" && <span className="chat-dock-tip">回车发送 · Esc 收起</span>}
        <button type="button" className="chat-dock-close" onClick={onClose} aria-label="收起面板">
          <X size={15} />
        </button>
      </div>

      {mode === "chat" ? (
        <>
          <div className="chat-dock-list" ref={listRef}>
            {chat.length === 0 ? (
              <p className="chat-empty">还没有人说话，来打个招呼吧 ~ 发言会以气泡出现在头像上方</p>
            ) : (
              chat.slice(-40).map((message) => (
                <div key={message.id} className={clsx("chat-line", message.playerId === myId && "is-me")}>
                  <span className="chat-line-name">{message.name}</span>
                  {message.kind === "sticker" ? (
                    <span className="chat-line-sticker">{message.content}</span>
                  ) : (
                    <span className="chat-line-text">{message.content}</span>
                  )}
                </div>
              ))
            )}
          </div>
          <form
            className="chat-dock-form"
            onSubmit={(e) => {
              e.preventDefault();
              onSend();
            }}
          >
            <input
              ref={inputRef}
              className="input-cute chat-dock-input"
              value={value}
              maxLength={120}
              onChange={(e) => onChange(e.target.value)}
              placeholder="说点什么…（回车发送）"
              aria-label="聊天内容"
            />
            <button type="submit" className="btn-cute bg-sky chat-dock-send" disabled={!value.trim()} aria-label="发送聊天">
              <Send size={15} />
            </button>
          </form>
        </>
      ) : (
        <div className="sticker-tray">
          {stickers.length === 0 ? (
            <p className="chat-empty">管理员还没有上架表情包哦 ~</p>
          ) : (
            stickers.map((sticker) => (
              <button
                key={sticker.id}
                type="button"
                className="sticker-btn"
                style={{ backgroundColor: sticker.bgColor }}
                title={sticker.name}
                onClick={() => onSticker(sticker.id)}
              >
                {sticker.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={sticker.imageUrl} alt={sticker.name} />
                ) : (
                  <span>{sticker.emoji}</span>
                )}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
