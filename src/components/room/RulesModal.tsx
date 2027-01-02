"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { COLOR_HEX } from "@/components/UnoCard";
import type { CardColor } from "@/lib/types";

function CardChip({ color, glyph }: { color: CardColor; glyph: string }) {
  return (
    <span className="rule-card-chip" style={{ backgroundColor: COLOR_HEX[color] }} aria-hidden="true">
      {glyph}
    </span>
  );
}

function RuleRow({
  icon,
  name,
  children,
}: {
  icon: ReactNode;
  name: string;
  children: ReactNode;
}) {
  return (
    <li className="rule-row">
      <span className="rule-row-icon">{icon}</span>
      <span className="rule-row-body">
        <b>{name}</b>
        <span>{children}</span>
      </span>
    </li>
  );
}

export function RulesModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-mask" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rules-modal-title"
        className="modal-card panel-cute rules-modal animate-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rules-head">
          <div>
            <h2 id="rules-modal-title" className="rules-title">游戏规则</h2>
            <p className="rules-sub">UNO 玩法与功能牌说明</p>
          </div>
          <button type="button" className="rules-close" onClick={onClose} aria-label="关闭游戏规则">
            <X size={17} />
          </button>
        </div>

        <div className="rules-body">
          <section className="rules-section">
            <h3>怎么玩</h3>
            <ul className="rules-list">
              <li>普通房 2~4 人，每人发 7 张牌；聚会房 5~8 人，每人发 5 张牌，使用双副牌堆。</li>
              <li>按顺时针轮流行动：打出的牌要与弃牌堆顶牌<b>同色</b>或<b>同数字 / 同符号</b>，万能牌随时可以打出。</li>
              <li>轮到你时如果没有能出的牌，可以点「跳过」摸 1 张牌并直接结束回合（摸后不能立即再出）。</li>
              <li>先把手牌出完的玩家获胜：得 100 分 + 其他玩家剩余手牌点数；其他玩家按剩余点数扣一半分（不低于 0）。</li>
            </ul>
          </section>

          <section className="rules-section">
            <h3>功能牌说明</h3>
            <ul className="rules-list rules-cards">
              <RuleRow icon={<CardChip color="red" glyph="⊘" />} name="跳过">
                多人局跳过下一位玩家；2 人局只结束当前回合，由对手行动，不会连续出牌。
              </RuleRow>
              <RuleRow icon={<CardChip color="blue" glyph="⇄" />} name="反转">
                反转出牌方向；2 人局同样只结束当前回合，轮到对手行动。
              </RuleRow>
              <RuleRow icon={<CardChip color="yellow" glyph="+2" />} name="加 2">
                下一位摸 2 张并进入 5 秒受限；多人局跳过其回合，2 人局则由对手继续出牌。
              </RuleRow>
              <RuleRow icon={<CardChip color="wild" glyph="✦" />} name="变色（万能牌）">
                打出时指定红、黄、蓝、绿之一，作为接下来的有效颜色；出牌后结束当前回合。
              </RuleRow>
              <RuleRow icon={<CardChip color="wild" glyph="+4" />} name="加 4">
                指定一种颜色，下一位摸 4 张并进入 5 秒受限；多人局跳过其回合，2 人局由对手继续出牌。
              </RuleRow>
              <RuleRow icon={<CardChip color="green" glyph="☠" />} name="命运转盘（俄罗斯转盘）">
                下一位被送上转盘：点击开始后指针转 3 秒，在「安全 / +1 / +2 / +3 / +4 / +5」中等概率出结果，抽中多少罚摸多少。作为最后一张手牌打出时直接获胜。
              </RuleRow>
            </ul>
            <p className="rules-note">功能牌命中玩家后，被命中玩家会看到该牌面 3 秒（1.5 倍手牌大小、晃动）再淡出 2 秒；其他玩家看到牌面停在其头像旁 3 秒再淡出 2 秒。期间所有玩家等待展示结束才能继续操作。</p>
          </section>

          <section className="rules-section">
            <h3>UNO 审判</h3>
            <ul className="rules-list">
              <li>出牌后只剩 1 张牌时，开启固定 3 秒 UNO 窗口；窗口内点「UNO!」拍下，没拍下就等于没喊 UNO。</li>
              <li>即使立刻拍下 UNO，也要等满 3 秒窗口结束才轮到下家操作；窗口期间任何玩家都不能出牌或摸牌。</li>
              <li>只有下家可以在窗口内点「UNO 审判」：对方未拍 UNO 则对方罚摸 2 张并受限；对方已拍 UNO 则审判者罚摸 2 张并受限。其他玩家不能审判。</li>
            </ul>
          </section>

          <section className="rules-section">
            <h3>计时与操作缓冲</h3>
            <ul className="rules-list">
              <li>正常出牌限时 10 秒；受限状态限时 5 秒。</li>
              <li>每次出牌 / 摸牌结束后有 1 秒缓冲，缓冲期间下家不能操作；倒计时从缓冲结束后才开始，避免网络延迟造成误判。</li>
              <li>超时会自动罚摸 1 张牌并进入受限；被加牌、被审判罚牌或超时后，下一次出牌都只有 5 秒。</li>
              <li>对局中可点击顶栏「申请暂停 / 恢复继续」：需二次确认，并由除发起人外的所有玩家全票同意才生效；每位玩家每局只能申请暂停 1 次。</li>
            </ul>
          </section>

          <section className="rules-section">
            <h3>房间小贴士</h3>
            <ul className="rules-list">
              <li>等待开局时，非房主玩家需要点击「准备」；所有玩家都准备后，房主的「开始牌局」按钮才会亮起。复制房号 / 邀请链接 / 复制链接仅房主可见。</li>
              <li>对局结束后其他玩家默认已准备，可点「取消准备」；全员准备后房主点击「再来一局」开启新一局。</li>
              <li>游玩期间强制离开需要二次确认，离开后座位与手牌会被清除，其他玩家继续游戏并看到「XX 退出了房间」播报 3 秒。</li>
              <li>发言和表情气泡会在牌桌上停留 6 秒。</li>
            </ul>
          </section>
        </div>

        <button type="button" className="btn-cute bg-mint text-sm rules-ok" onClick={onClose}>知道啦</button>
      </div>
    </div>
  );
}
