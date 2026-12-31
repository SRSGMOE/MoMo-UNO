"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, BarChart3, Shield, Sticker as StickerIcon, Users, Settings, ScrollText, LogOut, Plus, Trash2, Pencil, Ban, CheckCircle2 } from "lucide-react";
import { Mascot } from "@/components/Mascot";
import { AVATARS } from "@/lib/default-data";
import { DEFAULT_ADMIN_PASSWORD, DEFAULT_ADMIN_TOTP_SECRET } from "@/lib/constants";
import { generateTotpCode } from "@/lib/totp-client";
import type { AuditLog, RoomSnapshot, Sticker, SystemConfig, User } from "@/lib/types";

type Tab = "overview" | "rooms" | "stickers" | "users" | "config" | "audit";

interface MailStatus {
  configured: boolean;
  provider: string;
  from: string | null;
}

interface Overview {
  onlinePlayers: number; activeTables: number; maxTables: number;
  totalUsers: number; bannedUsers: number; totalStickers: number; enabledStickers: number;
  playingTables: number; waitingTables: number; config: SystemConfig; serverNow: number;
}

async function adminFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: "include",
    headers: { "content-type": "application/json", ...(init.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data as T;
}

export default function AdminPage() {
  const [loggedIn, setLoggedIn] = useState(false);
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [tab, setTab] = useState<Tab>("overview");

  const [overview, setOverview] = useState<Overview | null>(null);
  const [rooms, setRooms] = useState<RoomSnapshot[]>([]);
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [config, setConfig] = useState<SystemConfig | null>(null);
  const [mail, setMail] = useState<MailStatus | null>(null);
  const [logs, setLogs] = useState<AuditLog[]>([]);

  const [stickerForm, setStickerForm] = useState<Partial<Sticker>>({});
  const [userForm, setUserForm] = useState<Partial<User> & { password?: string }>({});
  const [configForm, setConfigForm] = useState<Partial<SystemConfig>>({});

  const show = (msg: string) => { setToast(msg); setTimeout(() => setToast(""), 3500); };

  const loadAll = useCallback(async () => {
    try {
      const [ov, rm, st, us, cf, lg] = await Promise.all([
        adminFetch<Overview>("/api/admin/overview"),
        adminFetch<{ rooms: RoomSnapshot[] }>("/api/admin/rooms"),
        adminFetch<{ stickers: Sticker[] }>("/api/admin/stickers"),
        adminFetch<{ users: User[] }>("/api/admin/users"),
        adminFetch<{ config: SystemConfig; mail?: MailStatus }>("/api/admin/config"),
        adminFetch<{ logs: AuditLog[] }>("/api/admin/audit"),
      ]);
      setOverview(ov); setRooms(rm.rooms); setStickers(st.stickers); setUsers(us.users);
      setConfig(cf.config); setConfigForm(cf.config); setMail(cf.mail ?? null); setLogs(lg.logs);
      setLoggedIn(true);
    } catch (e) {
      setError((e as Error).message);
      setLoggedIn(false);
    }
  }, []);

  useEffect(() => { void loadAll(); }, [loadAll]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault(); setError("");
    try {
      // 未手填时自动按默认密钥 114514 生成当前验证码；服务端仍独立校验
      const code = totp.trim() || await generateTotpCode(DEFAULT_ADMIN_TOTP_SECRET);
      await adminFetch("/api/admin/login", { method: "POST", body: JSON.stringify({ username, password, totp: code }) });
      setPassword(""); setTotp("");
      await loadAll();
    } catch (err) { setError((err as Error).message); }
  };

  const fillDefaultTotp = async () => {
    setTotp(await generateTotpCode(DEFAULT_ADMIN_TOTP_SECRET));
  };

  const handleLogout = async () => {
    await adminFetch("/api/admin/logout", { method: "POST" });
    setLoggedIn(false); setOverview(null);
  };

  const saveSticker = async (e: React.FormEvent) => {
    e.preventDefault(); setError("");
    try {
      await adminFetch("/api/admin/stickers", { method: stickerForm.id ? "PUT" : "POST", body: JSON.stringify(stickerForm) });
      setStickerForm({});
      show("全服表情包已保存");
      await loadAll();
    } catch (err) { setError((err as Error).message); }
  };

  const deleteSticker = async (id: string) => {
    if (!window.confirm("确认删除这个全服表情包？")) return;
    await adminFetch(`/api/admin/stickers?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    show("已删除表情包"); await loadAll();
  };

  const saveUser = async (e: React.FormEvent) => {
    e.preventDefault(); setError("");
    try {
      await adminFetch("/api/admin/users", { method: userForm.id ? "PUT" : "POST", body: JSON.stringify(userForm) });
      setUserForm({});
      show("用户已保存"); await loadAll();
    } catch (err) { setError((err as Error).message); }
  };

  const toggleBan = async (u: User) => {
    const reason = u.status === "banned" ? undefined : window.prompt("封禁原因", "违反社区规范");
    if (u.status !== "banned" && reason === null) return;
    try {
      await adminFetch("/api/admin/users", {
        method: "PUT", body: JSON.stringify({ id: u.id, status: u.status === "banned" ? "active" : "banned", banReason: reason }),
      });
      show(u.status === "banned" ? "已解封用户" : "已封禁用户");
      await loadAll();
    } catch (err) { setError((err as Error).message); }
  };

  const deleteUser = async (id: string) => {
    if (!window.confirm("确认删除该用户？")) return;
    await adminFetch(`/api/admin/users?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    show("用户已删除"); await loadAll();
  };

  const saveConfig = async (e: React.FormEvent) => {
    e.preventDefault(); setError("");
    try {
      await adminFetch("/api/admin/config", { method: "PUT", body: JSON.stringify(configForm) });
      show("系统参数已更新"); await loadAll();
    } catch (err) { setError((err as Error).message); }
  };

  const closeRoom = async (code: string) => {
    if (!window.confirm(`确认强制解散房间 ${code}？`)) return;
    await adminFetch(`/api/admin/rooms?code=${encodeURIComponent(code)}`, { method: "DELETE" });
    show("房间已解散"); await loadAll();
  };

  if (!loggedIn) {
    return (
      <main className="admin-login-page mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
        <div className="panel-cute admin-panel p-8 text-center">
          <Mascot size={96} mood="judge" className="admin-mascot" />
          <h1 className="mt-3 text-2xl font-black">管理员后台</h1>
          <p className="mb-2 text-xs font-bold text-ink-soft">仅限授权管理员访问 · 所有操作留痕</p>
          <p className="mb-5 rounded-2xl bg-cream px-3 py-2 text-[11px] font-bold text-ink-soft">
            默认账号 <span className="text-sakura">admin</span> / 密码 <span className="text-sakura">{DEFAULT_ADMIN_PASSWORD}</span> · TOTP 密钥 {DEFAULT_ADMIN_TOTP_SECRET}（验证码自动填入）
          </p>
          <form onSubmit={handleLogin} className="space-y-3 text-left">
            <input className="input-cute" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="管理员账号" />
            <input className="input-cute" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={`密码（默认 ${DEFAULT_ADMIN_PASSWORD}）`} />
            <div className="flex gap-2">
              <input className="input-cute flex-1" value={totp} onChange={(e) => setTotp(e.target.value)} placeholder="TOTP 验证码（留空自动生成）" />
              <button className="btn-soft shrink-0 text-xs" type="button" onClick={() => void fillDefaultTotp()}>填入验证码</button>
            </div>
            {error && <div className="rounded-2xl bg-sakura-soft px-3 py-2 text-xs font-bold">{error}</div>}
            <button className="btn-cute w-full bg-sakura" type="submit"><Shield size={16} /> 登录后台</button>
          </form>
          <Link href="/" className="btn-soft mt-5 text-xs"><ArrowLeft size={14} /> 返回游戏大厅</Link>
        </div>
      </main>
    );
  }

  const tabs: Array<[Tab, string, React.ReactNode]> = [
    ["overview", "总览", <BarChart3 key="o" size={15} />],
    ["rooms", "房间监控", <Shield key="r" size={15} />],
    ["stickers", "表情包管理", <StickerIcon key="s" size={15} />],
    ["users", "用户管理", <Users key="u" size={15} />],
    ["config", "参数配置", <Settings key="c" size={15} />],
    ["audit", "审计日志", <ScrollText key="a" size={15} />],
  ];

  return (
    <main className="admin-page mx-auto max-w-6xl px-4 py-7">
      <header className="admin-header mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Mascot size={64} mood="judge" className="admin-mascot" />
          <div>
            <h1 className="text-2xl font-black">MoMo UNO 管理后台</h1>
            <p className="text-xs font-bold text-ink-soft">全服运营 · 表情包统一维护 · 用户治理</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Link href="/" className="btn-soft text-xs"><ArrowLeft size={14} /> 大厅</Link>
          <button className="btn-soft text-xs" onClick={handleLogout}><LogOut size={14} /> 退出</button>
        </div>
      </header>

      {toast && <div className="mb-4 rounded-2xl border-2 border-mint bg-mint-soft px-4 py-2 text-sm font-bold animate-pop">{toast}</div>}
      {error && <div className="mb-4 rounded-2xl border-2 border-sakura bg-sakura-soft px-4 py-2 text-sm font-bold">{error}</div>}

      <nav className="admin-nav mb-6 flex flex-wrap gap-2">
        {tabs.map(([key, label, icon]) => (
          <button key={key} onClick={() => setTab(key)}
            className={`btn-soft text-xs ${tab === key ? "bg-sakura text-white" : ""}`}>
            {icon} {label}
          </button>
        ))}
      </nav>

      {tab === "overview" && overview && (
        <div className="space-y-5">
          <div className="admin-stats grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["在线玩家", overview.onlinePlayers, "bg-sakura-soft"],
              ["活跃桌数 / 上限", `${overview.activeTables} / ${overview.maxTables}`, "bg-mint-soft"],
              ["注册用户 / 封禁", `${overview.totalUsers} / ${overview.bannedUsers}`, "bg-sky-soft"],
              ["全服表情包", `${overview.enabledStickers} / ${overview.totalStickers}`, "bg-lemon-soft"],
            ].map(([label, val, bg]) => (
              <div key={String(label)} className={`rounded-3xl border-2 border-white p-5 ${bg}`}>
                <div className="text-xs font-bold text-ink-soft">{label}</div>
                <div className="mt-1 text-2xl font-black">{val}</div>
              </div>
            ))}
          </div>
          <div className="panel-cute p-6">
            <h2 className="mb-3 text-base font-black">当前配置速览</h2>
            <div className="grid gap-2 text-xs font-bold text-ink-soft sm:grid-cols-3">
              <div>正常出牌：{overview.config.normalTurnSeconds} 秒</div>
              <div>受限出牌：{overview.config.restrictedTurnSeconds} 秒</div>
              <div>UNO 审判窗口：{overview.config.unoWindowSeconds} 秒</div>
              <div>未拍 UNO 罚摸：{overview.config.unoPenaltyDraw} 张</div>
              <div>误审罚摸：{overview.config.wrongChallengePenaltyDraw} 张</div>
              <div>普通/聚会桌时：{overview.config.defaultTableMinutes} / {overview.config.partyTableMinutes} 分钟</div>
            </div>
          </div>
        </div>
      )}

      {tab === "rooms" && (
        <section className="panel-cute p-6">
          <h2 className="mb-4 text-base font-black">实时房间监控（{rooms.length} 桌）</h2>
          {rooms.length === 0 ? <p className="text-sm font-bold text-ink-soft">当前没有活跃房间</p> : (
            <div className="space-y-3">
              {rooms.map((r) => (
                <div key={r.code} className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-cream p-4">
                  <div>
                    <div className="font-black">
                      {r.code} <span className="tag-cute ml-2 bg-mint-soft">{r.type === "party" ? "聚会房" : "普通房"}</span>
                      <span className="tag-cute ml-1 bg-sakura-soft">{r.status === "playing" ? "进行中" : "等待中"}</span>
                    </div>
                    <div className="mt-1 text-xs font-bold text-ink-soft">
                      {r.playerCount}/{r.maxPlayers} 人 · 房主 {r.players.find((p) => p.isHost)?.name || "-"} · 版本 v{r.version}
                    </div>
                  </div>
                  <button className="btn-soft text-xs" onClick={() => closeRoom(r.code)}><Trash2 size={14} /> 强制解散</button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === "stickers" && (
        <div className="admin-split grid gap-5 lg:grid-cols-[1fr_320px]">
          <section className="panel-cute p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-black">全服统一表情包（{stickers.length}）</h2>
              <span className="tag-cute bg-lemon-soft">玩家不可自定义</span>
            </div>
            <div className="admin-sticker-grid grid grid-cols-2 gap-3 sm:grid-cols-3">
              {stickers.map((s) => (
                <div key={s.id} className="rounded-3xl border-2 border-white bg-cream p-3">
                  <div className="rounded-2xl px-2 py-3 text-center text-lg font-black" style={{ backgroundColor: s.bgColor }}>
                    {s.imageUrl ? <img src={s.imageUrl} alt={s.name} className="mx-auto h-9 object-contain" /> : s.emoji}
                  </div>
                  <div className="mt-2 truncate text-xs font-black">{s.name}</div>
                  <div className="text-[11px] font-bold text-ink-soft">{s.category} · 排序 {s.sortOrder} · {s.enabled ? "启用" : "停用"}</div>
                  <div className="mt-2 flex gap-2 text-xs font-bold">
                    <button className="hover:text-sky" onClick={() => setStickerForm(s)}><Pencil size={13} className="inline" /> 编辑</button>
                    <button className="hover:text-sakura" onClick={() => deleteSticker(s.id)}><Trash2 size={13} className="inline" /> 删除</button>
                  </div>
                </div>
              ))}
            </div>
          </section>
          <form onSubmit={saveSticker} className="panel-cute h-fit p-5">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-black">
              <Plus size={15} /> {stickerForm.id ? "编辑表情" : "新增全服表情"}
            </h3>
            <div className="space-y-3">
              <input className="input-cute" placeholder="名称" value={stickerForm.name || ""} onChange={(e) => setStickerForm({ ...stickerForm, name: e.target.value })} />
              <input className="input-cute" placeholder="表情文字（如 UNO!）" value={stickerForm.emoji || ""} onChange={(e) => setStickerForm({ ...stickerForm, emoji: e.target.value })} />
              <input className="input-cute" placeholder="图片链接（选填，http/https）" value={stickerForm.imageUrl || ""} onChange={(e) => setStickerForm({ ...stickerForm, imageUrl: e.target.value })} />
              <select className="input-cute" value={stickerForm.category || "reaction"} onChange={(e) => setStickerForm({ ...stickerForm, category: e.target.value as Sticker["category"] })}>
                <option value="reaction">reaction 互动</option>
                <option value="uno">uno UNO 相关</option>
                <option value="taunt">taunt 调侃</option>
                <option value="party">party 聚会</option>
              </select>
              <input className="input-cute" type="number" placeholder="排序（越小越靠前）" value={stickerForm.sortOrder ?? 99} onChange={(e) => setStickerForm({ ...stickerForm, sortOrder: Number(e.target.value) })} />
              <label className="flex items-center gap-2 text-xs font-bold">
                <input type="checkbox" checked={stickerForm.enabled !== false} onChange={(e) => setStickerForm({ ...stickerForm, enabled: e.target.checked })} /> 启用该表情
              </label>
              <div className="flex gap-2">
                <button className="btn-cute flex-1 bg-sakura text-xs" type="submit">保存</button>
                {stickerForm.id && <button className="btn-soft text-xs" type="button" onClick={() => setStickerForm({})}>取消</button>}
              </div>
            </div>
          </form>
        </div>
      )}

      {tab === "users" && (
        <div className="admin-split grid gap-5 lg:grid-cols-[1fr_320px]">
          <section className="panel-cute p-6">
            <h2 className="mb-4 text-base font-black">用户列表（{users.length}）</h2>
            <div className="max-h-[560px] space-y-2 overflow-y-auto pr-1">
              {users.map((u) => (
                <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream p-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xl">{u.avatar}</span>
                    <div>
                      <div className="text-xs font-black">{u.nickname} <span className="font-bold text-ink-soft">@{u.username}</span></div>
                      <div className="text-[11px] font-bold text-ink-soft">
                        {u.role === "admin" ? "管理员" : "玩家"} · {u.status === "banned" ? `已封禁（${u.banReason || "-"}）` : "正常"}
                        {u.email ? ` · ${u.email}` : ""}
                        {u.note ? ` · ${u.note}` : ""}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2 text-xs font-bold">
                    <button className="hover:text-sky" onClick={() => setUserForm({ ...u })}><Pencil size={13} className="inline" /> 编辑</button>
                    <button className="hover:text-sakura" onClick={() => toggleBan(u)}>
                      {u.status === "banned" ? <CheckCircle2 size={13} className="inline" /> : <Ban size={13} className="inline" />}
                      {u.status === "banned" ? " 解封" : " 封禁"}
                    </button>
                    {u.id !== "admin-root" && <button className="hover:text-sakura" onClick={() => deleteUser(u.id)}><Trash2 size={13} /></button>}
                  </div>
                </div>
              ))}
            </div>
          </section>
          <form onSubmit={saveUser} className="panel-cute h-fit p-5">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-black"><Plus size={15} /> {userForm.id ? "编辑用户" : "添加用户"}</h3>
            <div className="space-y-3">
              <input className="input-cute" placeholder="用户名（唯一）" value={userForm.username || ""} onChange={(e) => setUserForm({ ...userForm, username: e.target.value })} />
              <input className="input-cute" placeholder="昵称" value={userForm.nickname || ""} onChange={(e) => setUserForm({ ...userForm, nickname: e.target.value })} />
              <select className="input-cute" value={userForm.avatar || "🌸"} onChange={(e) => setUserForm({ ...userForm, avatar: e.target.value })}>
                {AVATARS.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
              <select className="input-cute" value={userForm.role || "player"} onChange={(e) => setUserForm({ ...userForm, role: e.target.value as User["role"] })}>
                <option value="player">玩家</option>
                <option value="admin">管理员</option>
              </select>
              <select className="input-cute" value={userForm.status || "active"} onChange={(e) => setUserForm({ ...userForm, status: e.target.value as User["status"] })}>
                <option value="active">正常</option>
                <option value="banned">封禁</option>
              </select>
              <input className="input-cute" type="password" placeholder={userForm.id ? "留空则不修改密码" : "密码（管理员必填）"} value={userForm.password || ""} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} />
              <input className="input-cute" placeholder="备注" value={userForm.note || ""} onChange={(e) => setUserForm({ ...userForm, note: e.target.value })} />
              <input className="input-cute" placeholder="封禁原因（封禁时有效）" value={userForm.banReason || ""} onChange={(e) => setUserForm({ ...userForm, banReason: e.target.value })} />
              <div className="flex gap-2">
                <button className="btn-cute flex-1 bg-mint text-xs" type="submit">保存用户</button>
                {userForm.id && <button className="btn-soft text-xs" type="button" onClick={() => setUserForm({})}>取消</button>}
              </div>
            </div>
          </form>
        </div>
      )}

      {tab === "config" && config && (
        <form onSubmit={saveConfig} className="panel-cute p-6">
          <h2 className="mb-4 text-base font-black">运营与规则参数</h2>
          <div className="admin-config-grid grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block text-xs font-bold">
              最多同时在线桌数（1~100）
              <input className="input-cute mt-1" type="number" min={1} max={100} value={configForm.maxTables ?? config.maxTables}
                onChange={(e) => setConfigForm({ ...configForm, maxTables: Number(e.target.value) })} />
            </label>
            <label className="block text-xs font-bold">
              正常出牌等待（秒）
              <input className="input-cute mt-1" type="number" min={3} max={60} value={configForm.normalTurnSeconds ?? config.normalTurnSeconds}
                onChange={(e) => setConfigForm({ ...configForm, normalTurnSeconds: Number(e.target.value) })} />
            </label>
            <label className="block text-xs font-bold">
              受限出牌等待（秒）
              <input className="input-cute mt-1" type="number" min={1} max={60} value={configForm.restrictedTurnSeconds ?? config.restrictedTurnSeconds}
                onChange={(e) => setConfigForm({ ...configForm, restrictedTurnSeconds: Number(e.target.value) })} />
            </label>
            <label className="block text-xs font-bold">
              UNO 审判窗口（秒）
              <input className="input-cute mt-1" type="number" min={1} max={15} value={configForm.unoWindowSeconds ?? config.unoWindowSeconds}
                onChange={(e) => setConfigForm({ ...configForm, unoWindowSeconds: Number(e.target.value) })} />
            </label>
            <label className="block text-xs font-bold">
              未拍 UNO 罚摸张数
              <input className="input-cute mt-1" type="number" min={1} max={10} value={configForm.unoPenaltyDraw ?? config.unoPenaltyDraw}
                onChange={(e) => setConfigForm({ ...configForm, unoPenaltyDraw: Number(e.target.value) })} />
            </label>
            <label className="block text-xs font-bold">
              误审罚摸张数
              <input className="input-cute mt-1" type="number" min={1} max={10} value={configForm.wrongChallengePenaltyDraw ?? config.wrongChallengePenaltyDraw}
                onChange={(e) => setConfigForm({ ...configForm, wrongChallengePenaltyDraw: Number(e.target.value) })} />
            </label>
            <label className="block text-xs font-bold">
              超时罚摸张数
              <input className="input-cute mt-1" type="number" min={1} max={10} value={configForm.timeoutPenaltyDraw ?? config.timeoutPenaltyDraw}
                onChange={(e) => setConfigForm({ ...configForm, timeoutPenaltyDraw: Number(e.target.value) })} />
            </label>
            <label className="block text-xs font-bold">
              普通桌默认时长（分钟）
              <input className="input-cute mt-1" type="number" min={10} max={360} value={configForm.defaultTableMinutes ?? config.defaultTableMinutes}
                onChange={(e) => setConfigForm({ ...configForm, defaultTableMinutes: Number(e.target.value) })} />
            </label>
            <label className="block text-xs font-bold">
              聚会桌默认时长（分钟）
              <input className="input-cute mt-1" type="number" min={10} max={360} value={configForm.partyTableMinutes ?? config.partyTableMinutes}
                onChange={(e) => setConfigForm({ ...configForm, partyTableMinutes: Number(e.target.value) })} />
            </label>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-4 text-xs font-bold">
            <label className="flex items-center gap-2"><input type="checkbox" checked={configForm.allowNewRooms ?? config.allowNewRooms}
              onChange={(e) => setConfigForm({ ...configForm, allowNewRooms: e.target.checked })} /> 允许创建新房间</label>
          </div>

          <div className="mt-6 rounded-3xl border-2 border-cream bg-cream/50 p-4">
            <h3 className="mb-3 text-sm font-black">注册与邮箱验证</h3>
            <div className="admin-config-grid grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="flex items-center gap-2 rounded-2xl bg-white px-4 py-3 text-xs font-bold">
                <input type="checkbox" checked={configForm.allowRegistration ?? config.allowRegistration}
                  onChange={(e) => setConfigForm({ ...configForm, allowRegistration: e.target.checked })} /> 开放注册
              </label>
              <label className="flex items-center gap-2 rounded-2xl bg-white px-4 py-3 text-xs font-bold">
                <input type="checkbox" checked={configForm.emailVerifyRegister ?? config.emailVerifyRegister}
                  onChange={(e) => setConfigForm({ ...configForm, emailVerifyRegister: e.target.checked })} /> 注册需要邮箱验证码
              </label>
              <label className="flex items-center gap-2 rounded-2xl bg-white px-4 py-3 text-xs font-bold">
                <input type="checkbox" checked={configForm.emailVerifyReset ?? config.emailVerifyReset}
                  onChange={(e) => setConfigForm({ ...configForm, emailVerifyReset: e.target.checked })} /> 找回密码使用邮箱验证
              </label>
              <label className="block text-xs font-bold">
                验证码有效期（秒，60~1800）
                <input className="input-cute mt-1" type="number" min={60} max={1800}
                  value={configForm.emailCodeTtlSeconds ?? config.emailCodeTtlSeconds}
                  onChange={(e) => setConfigForm({ ...configForm, emailCodeTtlSeconds: Number(e.target.value) })} />
              </label>
              <label className="block text-xs font-bold">
                验证码发送间隔（秒，10~300）
                <input className="input-cute mt-1" type="number" min={10} max={300}
                  value={configForm.emailCodeCooldownSeconds ?? config.emailCodeCooldownSeconds}
                  onChange={(e) => setConfigForm({ ...configForm, emailCodeCooldownSeconds: Number(e.target.value) })} />
              </label>
            </div>
            <p className="mt-3 rounded-2xl bg-white px-4 py-2 text-[11px] font-bold leading-relaxed text-ink-soft">
              {mail?.configured
                ? `邮件服务已配置（${mail.provider}，发件人 ${mail.from}）。`
                : "邮件服务未配置：请设置环境变量 RESEND_API_KEY 与 MAIL_FROM。开发环境验证码会直接返回给前端显示，生产环境启用邮箱验证前请先配置邮件服务。"}
              <br />关闭“开放注册”后，大厅注册入口显示“尚未开放”，服务端同步拒绝注册；关闭“找回密码使用邮箱验证”后，玩家无法自助找回密码。
            </p>
          </div>

          <label className="mt-4 block text-xs font-bold">
            全站公告
            <input className="input-cute mt-1" maxLength={200} value={configForm.announcement ?? config.announcement}
              onChange={(e) => setConfigForm({ ...configForm, announcement: e.target.value })} />
          </label>
          <button className="btn-cute mt-5 bg-sakura text-xs" type="submit">保存配置</button>
          <p className="mt-3 text-[11px] font-bold text-ink-soft">
            说明：调低「最多同时在线桌数」只限制新建房间，不会强制中断已开桌子；受限秒数会自动约束不超过正常秒数。
          </p>
        </form>
      )}

      {tab === "audit" && (
        <section className="panel-cute p-6">
          <h2 className="mb-4 text-base font-black">管理员操作审计（最近 {logs.length} 条）</h2>
          {logs.length === 0 ? <p className="text-sm font-bold text-ink-soft">暂无记录</p> : (
            <div className="space-y-2">
              {logs.map((l) => (
                <div key={l.id} className="flex flex-wrap justify-between gap-2 rounded-2xl bg-cream px-4 py-2 text-xs font-bold">
                  <span>{new Date(l.createdAt).toLocaleString("zh-CN")} · {l.adminName} · {l.action} · {l.target}</span>
                  <span className="text-ink-soft">{l.detail}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
