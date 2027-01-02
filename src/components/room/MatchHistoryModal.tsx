"use client";

import { useEffect } from "react";
import clsx from "clsx";
import { Clock, History, Info, Trophy, X } from "lucide-react";
import type { MatchRecord } from "@/lib/types";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatClock(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m <= 0) return `${s} 秒`;
  return `${m} 分 ${s} 秒`;
}

export function MatchHistoryModal({
  records,
  myId,
  onClose,
}: {
  records: MatchRecord[];
  myId: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  // 最新一局排在最上面
  const list = [...records].reverse();

  return (
    <div className="modal-mask" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-modal-title"
        className="modal-card panel-cute history-modal animate-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="history-head">
          <div>
            <h2 id="history-modal-title" className="history-title">
              <History size={18} /> 对局记录
            </h2>
            <p className="history-sub">本房间共完成 {records.length} 局</p>
          </div>
          <button type="button" className="rules-close" onClick={onClose} aria-label="关闭对局记录">
            <X size={17} />
          </button>
        </div>

        <div className="history-body">
          {list.length === 0 ? (
            <div className="history-empty">
              <span aria-hidden="true">🃏</span>
              <p>还没有对局记录</p>
              <small>完成一局牌局后，结算结果会出现在这里。</small>
            </div>
          ) : (
            list.map((m) => (
              <article key={m.id} className="history-item">
                <div className="history-item-top">
                  <span className="history-no">第 {m.no} 局</span>
                  <span className={clsx("history-tag", m.reason === "win" ? "is-win" : "is-timeout")}>
                    {m.reason === "win" ? "分出胜负" : "时间到"}
                  </span>
                  <span className="history-meta">
                    <Clock size={11} /> {formatDuration(m.durationMs)} · {formatClock(m.endedAt)}
                  </span>
                </div>
                <p className="history-winner">
                  {m.winnerName ? (
                    <>
                      <Trophy size={13} /> {m.winnerName} 获胜
                    </>
                  ) : (
                    "本桌时长已到，本局平局收场"
                  )}
                </p>
                <div className="history-ranks">
                  {m.players.map((p, idx) => (
                    <div
                      key={p.id}
                      className={clsx("history-rank", p.isWinner && "is-winner", p.id === myId && "is-me")}
                    >
                      <span className="history-rank-pos">{idx + 1}</span>
                      <span className="history-rank-avatar" aria-hidden="true">{p.avatar}</span>
                      <span className="history-rank-name">{p.name}</span>
                      <span className="history-rank-hand">剩 {p.handCount} 张</span>
                      <span className="history-rank-score">{p.score} 分</span>
                      <span
                        className={clsx(
                          "history-rank-delta",
                          p.delta > 0 && "is-plus",
                          p.delta < 0 && "is-minus",
                        )}
                      >
                        {p.delta > 0 ? `+${p.delta}` : p.delta < 0 ? `${p.delta}` : "±0"}
                      </span>
                    </div>
                  ))}
                </div>
              </article>
            ))
          )}
        </div>

        <p className="history-note">
          <Info size={12} /> 离开房间后，对局记录将无法保存。
        </p>

        <button type="button" className="btn-cute bg-mint text-xs history-ok" onClick={onClose}>
          知道啦
        </button>
      </div>
    </div>
  );
}
