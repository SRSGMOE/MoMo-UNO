"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Shield, Sparkles, Users, Lock, Plus, LogIn, RefreshCw } from "lucide-react";
import { Mascot } from "@/components/Mascot";
import { AVATARS } from "@/lib/default-data";
import { apiFetch, getClientId, getProfile, saveProfile } from "@/lib/client";
import type { RoomSnapshot, RoomType, SystemConfig } from "@/lib/types";

export default function HomePage() {
  const router = useRouter();
  const [name, setName] = useState("小玩家");
  const [avatar, setAvatar] = useState("🌸");
  const [type, setType] = useState<RoomType>("normal");
  const [password, setPassword] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [joinPassword, setJoinPassword] = useState("");
  const [rooms, setRooms] = useState<RoomSnapshot[]>([]);
  const [config, setConfig] = useState<SystemConfig | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [kickedNotice, setKickedNotice] = useState<{ code: string; message: string } | null>(null);

  const loadRooms = async () => {
    try {
      const [roomRes, cfgRes] = await Promise.all([
        apiFetch<{ rooms: RoomSnapshot[] }>("/api/rooms"),
        apiFetch<{ config: SystemConfig }>("/api/config"),
      ]);
      setRooms(roomRes.rooms);
      setConfig(cfgRes.config);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  useEffect(() => {
    getClientId();
    const p = getProfile();
    setName(p.name);
    setAvatar(p.avatar);
    void loadRooms();
    const timer = setInterval(loadRooms, 8000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem("momo_kicked_notice");
      if (!raw) return;
      window.sessionStorage.removeItem("momo_kicked_notice");
      const data = JSON.parse(raw) as { code?: string; message?: string; at?: number };
      if (!data.at || Date.now() - data.at > 60_000) return;
      setKickedNotice({ code: data.code || "", message: data.message || "你已被房主请出房间" });
    } catch { /* 忽略损坏的提示数据 */ }
  }, []);

  useEffect(() => {
    if (!kickedNotice) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setKickedNotice(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [kickedNotice]);

  const ensureProfile = () => {
    saveProfile(name, avatar);
    return { name, avatar };
  };

  const handleCreate = async () => {
    setError(""); setBusy(true);
    try {
      const profile = ensureProfile();
      const res = await apiFetch<{ room: RoomSnapshot }>("/api/rooms", {
        method: "POST",
        body: JSON.stringify({ type, password: password || null, name: profile.name, avatar: profile.avatar }),
      });
      router.push(`/room/${res.room.code}`);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  const handleJoin = async (code: string, pwd: string) => {
    if (!code.trim()) { setError("请输入房间号"); return; }
    setError(""); setBusy(true);
    try {
      const profile = ensureProfile();
      await apiFetch(`/api/rooms/${encodeURIComponent(code.trim().toUpperCase())}/join`, {
        method: "POST",
        body: JSON.stringify({ password: pwd || null, name: profile.name, avatar: profile.avatar }),
      });
      router.push(`/room/${code.trim().toUpperCase()}`);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <main className="lobby-page mx-auto max-w-5xl px-4 py-8">
      <header className="lobby-header mb-8 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Mascot size={84} mood="happy" className="lobby-mascot" />
          <div>
            <h1 className="text-3xl font-black tracking-tight text-ink">MoMo UNO <span className="text-sakura">✦</span></h1>
            <p className="text-sm font-semibold text-ink-soft">可爱风多人联机 · UNO 审判 · 好友聚会必备</p>
          </div>
        </div>
        <Link href="/admin" className="btn-soft text-xs">
          <Shield size={15} /> 管理员后台
        </Link>
      </header>

      {config?.announcement && (
        <div className="mb-6 rounded-3xl border-2 border-lemon bg-lemon-soft/90 px-5 py-3 text-sm font-bold text-ink">
          <Sparkles className="mr-2 inline text-sakura" size={16} /> {config.announcement}
          <span className="ml-3 text-xs font-semibold text-ink-soft">在线 {rooms.length}/{config.maxTables} 桌</span>
        </div>
      )}

      <div className="lobby-grid grid gap-6 md:grid-cols-3">
        <section className="lobby-main panel-cute p-6 md:col-span-2">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-black"><span className="text-sakura">①</span> 我的名片</h2>
          <div className="lobby-avatar-row mb-4 flex flex-wrap gap-2">
            {AVATARS.map((a) => (
              <button key={a} type="button" onClick={() => setAvatar(a)}
                className={`lobby-avatar h-10 w-10 rounded-2xl border-2 text-xl transition ${avatar === a ? "scale-110 border-sakura bg-sakura-soft" : "border-white bg-cream"}`}>
                {a}
              </button>
            ))}
          </div>
          <input className="input-cute" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} placeholder="输入昵称" />

          <h2 className="mb-4 mt-7 flex items-center gap-2 text-lg font-black"><span className="text-mint">②</span> 创建房间</h2>
          <div className="mb-4 grid grid-cols-2 gap-3">
            {(["normal", "party"] as RoomType[]).map((t) => (
              <button key={t} type="button" onClick={() => setType(t)}
                className={`lobby-type-card rounded-3xl border-2 p-4 text-left transition ${type === t ? "border-sakura bg-sakura-soft/80" : "border-white bg-cream"}`}>
                <div className="text-base font-black">{t === "normal" ? "普通房间" : "聚会房间"}</div>
                <div className="text-xs font-bold text-ink-soft">{t === "normal" ? "2~4 人 · 每人 7 张" : "5~8 人 · 双副牌每人 5 张"}</div>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-[180px]">
              <Lock className="absolute left-3 top-3 text-ink-soft" size={16} />
              <input className="input-cute pl-9" type="password" maxLength={32} value={password}
                onChange={(e) => setPassword(e.target.value)} placeholder="房间密码（选填）" />
            </div>
            <button className="btn-cute bg-sakura" disabled={busy} onClick={handleCreate}>
              <Plus size={16} /> 开一桌
            </button>
          </div>
        </section>

        <section className="lobby-side panel-cute p-6">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-black"><span className="text-sky">③</span> 加入房间</h2>
          <input className="input-cute mb-3 uppercase tracking-widest" maxLength={6} value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())} placeholder="6 位房间号" />
          <input className="input-cute mb-4" type="password" maxLength={32} value={joinPassword}
            onChange={(e) => setJoinPassword(e.target.value)} placeholder="房间密码（如有）" />
          <button className="btn-cute w-full bg-sky" disabled={busy} onClick={() => handleJoin(joinCode, joinPassword)}>
            <LogIn size={16} /> 进去玩
          </button>
          <p className="mt-4 text-xs font-semibold leading-relaxed text-ink-soft">
            小提示：出牌等待 10 秒，被加牌或审判罚牌后下次出牌限时 5 秒；
            剩最后 1 张牌记得拍下 <b className="text-sakura">UNO</b> 哦！
          </p>
        </section>
      </div>

      {error && <div className="mt-5 rounded-2xl border-2 border-sakura bg-sakura-soft px-4 py-3 text-sm font-bold text-ink">{error}</div>}

      <section className="lobby-rooms panel-cute mt-8 p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-black"><Users size={19} className="text-mint" /> 当前开放的桌子</h2>
          <button className="btn-soft text-xs" onClick={loadRooms}><RefreshCw size={14} /> 刷新</button>
        </div>
        {rooms.length === 0 ? (
          <div className="rounded-3xl bg-cream px-4 py-8 text-center text-sm font-bold text-ink-soft">
            还没有人开桌，快来当第一位房主吧 ~
          </div>
        ) : (
          <div className="lobby-rooms-grid grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.map((r) => (
              <div key={r.code} className="rounded-3xl border-2 border-white bg-cream p-4">
                <div className="flex items-center justify-between">
                  <span className="text-lg font-black tracking-widest">{r.code}</span>
                  <span className={`tag-cute ${r.type === "party" ? "bg-grape-soft text-ink" : "bg-mint-soft text-ink"}`}>
                    {r.type === "party" ? "聚会房" : "普通房"}
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-2 text-xs font-bold text-ink-soft">
                  <span>{r.playerCount}/{r.maxPlayers} 人</span>
                  <span>·</span>
                  <span>{r.status === "playing" ? "进行中" : "等待中"}</span>
                  {r.hasPassword && <Lock size={12} />}
                </div>
                <button className="btn-cute mt-3 w-full bg-mint py-2 text-xs" disabled={busy || r.status === "playing"}
                  onClick={() => {
                    if (!r.hasPassword) return handleJoin(r.code, "");
                    const pwd = window.prompt(`房间 ${r.code} 需要密码`);
                    if (pwd !== null) handleJoin(r.code, pwd);
                  }}>
                  {r.status === "playing" ? "牌局进行中" : r.hasPassword ? "密码加入" : "加入这桌"}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <footer className="lobby-footer mt-8 text-center text-xs font-semibold text-ink-soft">
        MoMo UNO · 开源 MIT 协议 · 美术与吉祥物为原创设计
      </footer>

      {kickedNotice && (
        <div className="modal-mask" role="presentation" onClick={() => setKickedNotice(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="kicked-title"
            className="modal-card panel-cute animate-pop" onClick={(e) => e.stopPropagation()}>
            <Mascot size={88} mood="surprise" className="mx-auto" />
            <h3 id="kicked-title" className="mt-2 text-lg font-black">你已被房主请出房间</h3>
            <p className="mt-2 text-xs font-bold leading-relaxed text-ink-soft">
              {kickedNotice.code ? `已离开房间 ${kickedNotice.code}，回到大厅啦。` : "已回到大厅啦。"}
              <br />可以重新开一桌，或者加入其他小伙伴的房间~
            </p>
            <button className="btn-cute mt-5 w-full bg-sakura" autoFocus onClick={() => setKickedNotice(null)}>
              知道啦
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
