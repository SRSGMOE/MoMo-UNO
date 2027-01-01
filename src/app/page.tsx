"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check, Gamepad2, Lock, LogIn, LogOut, Plus, RefreshCw, Sparkles, User, Users, X,
} from "lucide-react";
import { Mascot } from "@/components/Mascot";
import { AVATARS, randomAvatar, randomEnglishNickname } from "@/lib/default-data";
import { apiFetch, getClientId, getProfile, setAuthClientId } from "@/lib/client";
import type { PublicUser, RoomSnapshot, RoomType, SystemConfig } from "@/lib/types";

type ModalKind = "info" | "create" | "join" | null;
type AuthTab = "login" | "register" | "reset";

interface Stats {
  onlineTables: number;
  onlinePlayers: number;
}

interface EmailCodeResult {
  ok: boolean;
  expiresInSeconds: number;
  cooldownSeconds: number;
  debugCode?: string;
}

export default function HomePage() {
  const router = useRouter();

  const [authUser, setAuthUser] = useState<PublicUser | null>(null);
  const [modal, setModal] = useState<ModalKind>(null);
  const [modalError, setModalError] = useState("");
  const [busy, setBusy] = useState(false);

  const [stats, setStats] = useState<Stats | null>(null);
  const [config, setConfig] = useState<SystemConfig | null>(null);

  // 登录 / 注册 / 找回密码
  const [authTab, setAuthTab] = useState<AuthTab>("login");
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [regUsername, setRegUsername] = useState("");
  const [regNickname, setRegNickname] = useState("");
  const [regAvatar, setRegAvatar] = useState(AVATARS[0]);
  const [regPassword, setRegPassword] = useState("");
  const [regConfirm, setRegConfirm] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regCode, setRegCode] = useState("");
  const [regCodeMsg, setRegCodeMsg] = useState("");
  const [regCodeBusy, setRegCodeBusy] = useState(false);
  const [regCodeCooldown, setRegCodeCooldown] = useState(0);

  const [resetUsername, setResetUsername] = useState("");
  const [resetEmail, setResetEmail] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");
  const [resetCodeMsg, setResetCodeMsg] = useState("");
  const [resetCodeBusy, setResetCodeBusy] = useState(false);
  const [resetCodeCooldown, setResetCodeCooldown] = useState(0);

  const [profileNotice, setProfileNotice] = useState("");
  const [lobbyNotice, setLobbyNotice] = useState("");

  // 已登录资料编辑
  const [editNickname, setEditNickname] = useState("");
  const [editAvatar, setEditAvatar] = useState(AVATARS[0]);

  // 创建 / 加入房间
  const [roomType, setRoomType] = useState<RoomType>("normal");
  const [createPassword, setCreatePassword] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [joinPassword, setJoinPassword] = useState("");

  const [kickedNotice, setKickedNotice] = useState<{ code: string; message: string } | null>(null);

  const loadStats = async () => {
    try {
      const res = await apiFetch<Stats>("/api/stats");
      setStats({ onlineTables: res.onlineTables, onlinePlayers: res.onlinePlayers });
    } catch { /* 状态栏刷新失败时保留上一次数据 */ }
  };

  const loadConfig = async (): Promise<SystemConfig | null> => {
    try {
      const res = await apiFetch<{ config: SystemConfig }>("/api/config");
      setConfig(res.config);
      return res.config;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    getClientId();
    void (async () => {
      try {
        const res = await apiFetch<{ user: PublicUser | null }>("/api/auth/me");
        setAuthUser(res.user);
        setAuthClientId(res.user ? res.user.id : null);
        if (res.user) {
          setEditNickname(res.user.nickname);
          setEditAvatar(res.user.avatar);
        }
      } catch {
        setAuthClientId(null);
      }
    })();
    void loadStats();
    void loadConfig();
    // 在线桌数 / 在线人数每 5 分钟刷新一次
    const timer = setInterval(loadStats, 5 * 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (regCodeCooldown <= 0) return;
    const timer = setTimeout(() => setRegCodeCooldown((v) => Math.max(0, v - 1)), 1000);
    return () => clearTimeout(timer);
  }, [regCodeCooldown]);

  useEffect(() => {
    if (resetCodeCooldown <= 0) return;
    const timer = setTimeout(() => setResetCodeCooldown((v) => Math.max(0, v - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resetCodeCooldown]);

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
    if (!kickedNotice && !modal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (modal) closeModal();
      if (kickedNotice) setKickedNotice(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kickedNotice, modal]);

  const showLobbyNotice = (message: string) => {
    setLobbyNotice(message);
    window.setTimeout(() => setLobbyNotice((v) => (v === message ? "" : v)), 3200);
  };

  const closeModal = () => {
    setModal(null);
    setModalError("");
    setProfileNotice("");
  };

  const openInfo = () => {
    setModalError("");
    setProfileNotice("");
    if (authUser) {
      setEditNickname(authUser.nickname);
      setEditAvatar(authUser.avatar);
    } else {
      setAuthTab("login");
      void loadConfig();
    }
    setModal("info");
  };

  const openCreate = () => {
    if (!authUser) {
      openInfo();
      setModalError("请先登录账号后再创建房间");
      return;
    }
    setModalError("");
    setModal("create");
  };

  const openJoin = () => {
    if (!authUser) {
      openInfo();
      setModalError("请先登录账号后再加入房间");
      return;
    }
    setModalError("");
    setModal("join");
  };

  const prepareRegister = () => {
    setAuthTab("register");
    setModalError("");
    setProfileNotice("");
    setRegUsername("");
    setRegNickname(randomEnglishNickname());
    setRegAvatar(randomAvatar());
    setRegPassword("");
    setRegConfirm("");
    setRegEmail("");
    setRegCode("");
    setRegCodeMsg("");
    setRegCodeCooldown(0);
    void loadConfig();
  };

  const openReset = () => {
    setAuthTab("reset");
    setModalError("");
    setProfileNotice("");
    setResetUsername(loginUsername);
    setResetEmail("");
    setResetCode("");
    setResetPassword("");
    setResetConfirm("");
    setResetCodeMsg("");
    setResetCodeCooldown(0);
    void loadConfig();
  };

  const applyAuthUser = (user: PublicUser) => {
    setAuthUser(user);
    setAuthClientId(user.id);
    setEditNickname(user.nickname);
    setEditAvatar(user.avatar);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setModalError("");
    setProfileNotice("");
    setBusy(true);
    try {
      const res = await apiFetch<{ user: PublicUser }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: loginUsername, password: loginPassword }),
      });
      applyAuthUser(res.user);
      setLoginPassword("");
      setAuthTab("login");
      closeModal();
      showLobbyNotice("登录成功，欢迎回来！");
    } catch (err) {
      setModalError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setModalError("");
    setProfileNotice("");
    if (regPassword !== regConfirm) {
      setModalError("两次输入的密码不一致");
      return;
    }
    if (config?.emailVerifyRegister && !regCode.trim()) {
      setModalError("请先获取并填写邮箱验证码");
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ user: PublicUser }>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          username: regUsername,
          nickname: regNickname,
          avatar: regAvatar,
          password: regPassword,
          confirmPassword: regConfirm,
          email: regEmail,
          emailCode: regCode,
        }),
      });
      applyAuthUser(res.user);
      setRegPassword("");
      setRegConfirm("");
      setRegCode("");
      setRegCodeMsg("");
      setRegCodeCooldown(0);
      setAuthTab("login");
      closeModal();
      showLobbyNotice("注册成功，已自动登录！");
    } catch (err) {
      setModalError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSendCode = async (purpose: "register" | "reset") => {
    if (purpose === "register") {
      if (regCodeBusy || regCodeCooldown > 0) return;
      if (!regEmail.trim()) {
        setModalError("请先填写邮箱地址");
        return;
      }
      setModalError("");
      setRegCodeBusy(true);
      try {
        const res = await apiFetch<EmailCodeResult>("/api/auth/email-code", {
          method: "POST",
          body: JSON.stringify({ purpose: "register", email: regEmail.trim() }),
        });
        const minutes = Math.max(1, Math.round(res.expiresInSeconds / 60));
        setRegCodeMsg(res.debugCode
          ? `开发模式验证码：${res.debugCode}`
          : `验证码已发送至 ${regEmail.trim()}，${minutes} 分钟内有效`);
        setRegCodeCooldown(res.cooldownSeconds);
      } catch (err) {
        setModalError((err as Error).message);
      } finally {
        setRegCodeBusy(false);
      }
      return;
    }

    if (resetCodeBusy || resetCodeCooldown > 0) return;
    if (!resetUsername.trim() || !resetEmail.trim()) {
      setModalError("请先填写账号和邮箱地址");
      return;
    }
    setModalError("");
    setResetCodeBusy(true);
    try {
      const res = await apiFetch<EmailCodeResult>("/api/auth/email-code", {
        method: "POST",
        body: JSON.stringify({ purpose: "reset", username: resetUsername.trim(), email: resetEmail.trim() }),
      });
      const minutes = Math.max(1, Math.round(res.expiresInSeconds / 60));
      setResetCodeMsg(res.debugCode
        ? `开发模式验证码：${res.debugCode}`
        : `验证码已发送至 ${resetEmail.trim()}，${minutes} 分钟内有效`);
      setResetCodeCooldown(res.cooldownSeconds);
    } catch (err) {
      setModalError((err as Error).message);
    } finally {
      setResetCodeBusy(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setModalError("");
    setProfileNotice("");
    if (resetPassword !== resetConfirm) {
      setModalError("两次输入的密码不一致");
      return;
    }
    if (!resetCode.trim()) {
      setModalError("请先获取并填写邮箱验证码");
      return;
    }
    setBusy(true);
    try {
      await apiFetch("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({
          username: resetUsername,
          email: resetEmail,
          code: resetCode,
          password: resetPassword,
          confirmPassword: resetConfirm,
        }),
      });
      setLoginUsername(resetUsername.trim());
      setLoginPassword("");
      setResetPassword("");
      setResetConfirm("");
      setResetCode("");
      setResetCodeMsg("");
      setResetCodeCooldown(0);
      setAuthTab("login");
      setProfileNotice("密码已重置，请使用新密码登录");
    } catch (err) {
      setModalError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setModalError("");
    setProfileNotice("");
    if (!editNickname.trim()) {
      setModalError("昵称不能为空");
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ user: PublicUser }>("/api/auth/profile", {
        method: "PUT",
        body: JSON.stringify({ nickname: editNickname, avatar: editAvatar }),
      });
      applyAuthUser(res.user);
      setProfileNotice("资料已保存");
    } catch (err) {
      setModalError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    if (busy) return;
    setBusy(true);
    setModalError("");
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch { /* 即使请求失败也清理本地登录态 */ }
    setAuthUser(null);
    setAuthClientId(null);
    setEditNickname("");
    setEditAvatar(AVATARS[0]);
    setProfileNotice("");
    setBusy(false);
    closeModal();
    showLobbyNotice("已退出登录");
  };

  const profilePayload = () => {
    if (authUser) return { name: authUser.nickname, avatar: authUser.avatar };
    return getProfile();
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setModalError("");
    setBusy(true);
    try {
      const profile = profilePayload();
      const res = await apiFetch<{ room: RoomSnapshot }>("/api/rooms", {
        method: "POST",
        body: JSON.stringify({
          type: roomType,
          password: createPassword || null,
          name: profile.name,
          avatar: profile.avatar,
        }),
      });
      router.push(`/room/${res.room.code}`);
    } catch (err) {
      setModalError((err as Error).message);
      setBusy(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const code = joinCode.trim().toUpperCase();
    if (!code) {
      setModalError("请输入房间号码");
      return;
    }
    setModalError("");
    setBusy(true);
    try {
      const profile = profilePayload();
      await apiFetch(`/api/rooms/${encodeURIComponent(code)}/join`, {
        method: "POST",
        body: JSON.stringify({
          password: joinPassword || null,
          name: profile.name,
          avatar: profile.avatar,
        }),
      });
      router.push(`/room/${code}`);
    } catch (err) {
      setModalError((err as Error).message);
      setBusy(false);
    }
  };

  const modalTitle = modal === "info" ? "我的信息" : modal === "create" ? "创建房间" : modal === "join" ? "加入房间" : "";
  const registrationOpen = config?.allowRegistration !== false;
  const emailVerifyRegister = Boolean(config?.emailVerifyRegister);
  const resetEnabled = config?.emailVerifyReset !== false;

  return (
    <main className="lobby-page mx-auto max-w-4xl px-4 py-8">
      <header className="lobby-header mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Mascot size={84} mood="happy" className="lobby-mascot" />
          <div>
            <h1 className="text-3xl font-black tracking-tight text-ink">MoMo UNO <span className="text-sakura">✦</span></h1>
            <p className="text-sm font-semibold text-ink-soft">可爱风多人联机 · UNO 审判 · 好友聚会必备</p>
          </div>
        </div>
      </header>

      {lobbyNotice && (
        <div role="status" className="lobby-notice mb-4 rounded-3xl border-2 border-white bg-mint-soft px-5 py-2.5 text-center text-sm font-black text-ink shadow-card">
          {lobbyNotice}
        </div>
      )}

      {/* 状态栏：在线桌数 / 在线人数（每 5 分钟刷新一次） */}
      <section className="lobby-status panel-cute mb-6 flex flex-wrap items-center justify-center gap-x-7 gap-y-2 px-5 py-3 text-sm font-black" aria-label="在线状态">
        <span className="inline-flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-mint-soft text-ink"><Users size={16} /></span>
          在线桌数 <b className="text-sakura">{stats ? stats.onlineTables : "--"}</b>
        </span>
        <span className="hidden h-5 w-0.5 rounded-full bg-sakura-soft sm:inline-block" aria-hidden="true" />
        <span className="inline-flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-sky-soft text-ink"><User size={16} /></span>
          在线人数 <b className="text-sakura">{stats ? stats.onlinePlayers : "--"}</b>
        </span>
        <span className="w-full text-center text-[11px] font-bold text-ink-soft sm:w-auto">每 5 分钟刷新一次</span>
      </section>

      {config?.announcement && (
        <div className="lobby-announcement mb-6 rounded-3xl border-2 border-lemon bg-lemon-soft/90 px-5 py-3 text-sm font-bold text-ink">
          <Sparkles className="mr-2 inline text-sakura" size={16} /> {config.announcement}
        </div>
      )}

      {/* 四大区域：我的信息 / 创建房间 / 加入房间 / 敬请期待 */}
      <div className="lobby-areas grid gap-4 sm:grid-cols-2">
        <button type="button" onClick={openInfo} className="lobby-area lobby-area-info panel-cute p-6 text-left transition hover:-translate-y-1">
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-sakura-soft text-ink"><User size={24} /></span>
            <div className="min-w-0">
              <div className="text-lg font-black">我的信息</div>
              <div className="text-xs font-bold text-ink-soft">
                {authUser ? "点击管理头像与昵称" : "登录 / 注册账号后可修改资料"}
              </div>
            </div>
          </div>
          {authUser ? (
            <div className="mt-4 flex items-center gap-3 rounded-2xl bg-cream px-4 py-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-2xl shadow-card">{authUser.avatar}</span>
              <div className="min-w-0">
                <div className="truncate text-sm font-black">{authUser.nickname}</div>
                <div className="truncate text-xs font-bold text-ink-soft">@{authUser.username}</div>
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-2xl bg-cream px-4 py-3 text-base font-black text-ink-soft">请先登录</div>
          )}
        </button>

        <button type="button" onClick={openCreate} className="lobby-area lobby-area-create panel-cute p-6 text-left transition hover:-translate-y-1">
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-mint-soft text-ink"><Plus size={24} /></span>
            <div className="min-w-0">
              <div className="text-lg font-black">创建房间</div>
              <div className="text-xs font-bold text-ink-soft">开一桌 UNO，邀请好友加入</div>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2 rounded-2xl bg-cream px-4 py-3 text-xs font-bold text-ink-soft">
            <Gamepad2 size={16} /> 当前游戏：UNO <span className="ml-auto">支持设置房间密码</span>
          </div>
        </button>

        <button type="button" onClick={openJoin} className="lobby-area lobby-area-join panel-cute p-6 text-left transition hover:-translate-y-1">
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-sky-soft text-ink"><LogIn size={24} /></span>
            <div className="min-w-0">
              <div className="text-lg font-black">加入房间</div>
              <div className="text-xs font-bold text-ink-soft">输入房间号码和密码加入牌桌</div>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2 rounded-2xl bg-cream px-4 py-3 text-xs font-bold text-ink-soft">
            <Lock size={16} /> 有密码的房间需要输入密码
          </div>
        </button>

        <button type="button" disabled aria-disabled="true" className="lobby-area lobby-area-soon panel-cute cursor-not-allowed p-6 text-left opacity-75">
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-grape-soft text-ink"><Sparkles size={24} /></span>
            <div className="min-w-0">
              <div className="text-lg font-black">敬请期待</div>
              <div className="text-xs font-bold text-ink-soft">更多游戏与玩法正在筹备中</div>
            </div>
          </div>
          <div className="mt-4 rounded-2xl bg-cream px-4 py-3 text-xs font-bold text-ink-soft">新玩法即将上线，先来一局 UNO 吧 ~</div>
        </button>
      </div>

      <footer className="lobby-footer mt-8 text-center text-xs font-semibold text-ink-soft">
        MoMo UNO · 开源 MIT 协议 · 美术与吉祥物为原创设计
      </footer>

      {modal && (
        <div className="modal-mask" role="presentation" onClick={closeModal}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="lobby-modal-title"
            className="modal-card lobby-modal panel-cute animate-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 id="lobby-modal-title" className="text-lg font-black">{modalTitle}</h3>
              <button
                type="button"
                onClick={closeModal}
                aria-label="关闭"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-cream text-ink-soft transition hover:text-ink"
              >
                <X size={16} />
              </button>
            </div>

            {modal === "info" && !authUser && (
              <div>
                <div className="lobby-auth-head text-center">
                  <Mascot size={70} mood="happy" className="mx-auto" />
                  <h4 className="mt-1 text-base font-black">请先登录</h4>
                  <p className="mt-1 text-xs font-bold text-ink-soft">登录后即可在“我的信息”中更换头像和昵称</p>
                </div>

                {profileNotice && (
                  <div className="mt-3 rounded-2xl bg-mint-soft px-4 py-2 text-center text-xs font-black text-ink">{profileNotice}</div>
                )}

                <div className="lobby-auth-tabs mt-4 grid grid-cols-2 gap-1 rounded-2xl bg-cream p-1">
                  <button
                    type="button"
                    onClick={() => { setAuthTab("login"); setModalError(""); setProfileNotice(""); }}
                    className={`rounded-xl px-3 py-2 text-sm font-black transition ${authTab === "login" ? "bg-white text-sakura shadow-card" : "text-ink-soft"}`}
                  >
                    登录
                  </button>
                  <button
                    type="button"
                    onClick={prepareRegister}
                    className={`rounded-xl px-3 py-2 text-sm font-black transition ${authTab === "register" ? "bg-white text-sakura shadow-card" : "text-ink-soft"}`}
                  >
                    注册账号
                  </button>
                </div>

                {authTab === "login" && (
                  <form onSubmit={handleLogin} className="lobby-form lobby-form-login mt-4 space-y-3">
                    <label className="block text-xs font-black">
                      账号
                      <input
                        className="input-cute mt-1"
                        value={loginUsername}
                        onChange={(e) => setLoginUsername(e.target.value)}
                        placeholder="请输入账号"
                        autoComplete="username"
                        autoFocus
                      />
                    </label>
                    <label className="block text-xs font-black">
                      密码
                      <input
                        className="input-cute mt-1"
                        type="password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="请输入密码"
                        autoComplete="current-password"
                      />
                    </label>
                    <button type="submit" className="btn-cute w-full bg-sakura" disabled={busy}>
                      <LogIn size={16} /> 登录
                    </button>
                    <div className="text-center text-xs font-bold">
                      {resetEnabled ? (
                        <button type="button" className="font-black text-sakura hover:underline" onClick={openReset}>
                          忘记密码？通过邮箱找回
                        </button>
                      ) : (
                        <span className="text-ink-soft">找回密码暂未开放</span>
                      )}
                    </div>
                  </form>
                )}

                {authTab === "register" && !registrationOpen && (
                  <div className="mt-4 rounded-3xl bg-cream px-4 py-8 text-center">
                    <Mascot size={72} mood="surprise" className="mx-auto" />
                    <div className="mt-2 text-base font-black">尚未开放</div>
                    <p className="mt-1 text-xs font-bold text-ink-soft">注册功能尚未开放，请稍后再来或联系管理员~</p>
                  </div>
                )}

                {authTab === "register" && registrationOpen && (
                  <form onSubmit={handleRegister} className="lobby-form lobby-form-register mt-4 space-y-3">
                    <label className="block text-xs font-black">
                      账号
                      <input
                        className="input-cute mt-1"
                        value={regUsername}
                        onChange={(e) => setRegUsername(e.target.value)}
                        placeholder="3~20 位字母、数字或下划线"
                        autoComplete="username"
                        autoFocus
                      />
                    </label>
                    <div>
                      <label className="block text-xs font-black" htmlFor="reg-nickname">
                        昵称
                      </label>
                      <div className="mt-1 flex gap-2">
                        <input
                          id="reg-nickname"
                          className="input-cute"
                          value={regNickname}
                          maxLength={16}
                          onChange={(e) => setRegNickname(e.target.value)}
                          placeholder="输入昵称"
                        />
                        <button
                          type="button"
                          className="btn-soft shrink-0 px-3 text-xs"
                          title="随机生成英文昵称"
                          aria-label="随机生成英文昵称"
                          onClick={() => setRegNickname(randomEnglishNickname())}
                        >
                          <RefreshCw size={14} /> 随机
                        </button>
                      </div>
                    </div>
                    <div className="lobby-span-full">
                      <div className="text-xs font-black">
                        头像 <span className="font-bold text-ink-soft">（从系统自带头像中选择）</span>
                      </div>
                      <div className="lobby-avatar-grid mt-1.5 grid grid-cols-6 gap-2">
                        {AVATARS.map((a) => (
                          <button
                            key={a}
                            type="button"
                            onClick={() => setRegAvatar(a)}
                            aria-label={`选择头像 ${a}`}
                            aria-pressed={regAvatar === a}
                            className={`grid h-10 w-10 place-items-center rounded-2xl border-2 text-xl transition ${regAvatar === a ? "scale-105 border-sakura bg-sakura-soft" : "border-white bg-cream"}`}
                          >
                            {a}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="block text-xs font-black">
                      密码
                      <input
                        className="input-cute mt-1"
                        type="password"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="6~64 位密码"
                        autoComplete="new-password"
                      />
                    </label>
                    <label className="block text-xs font-black">
                      再次确认密码
                      <input
                        className="input-cute mt-1"
                        type="password"
                        value={regConfirm}
                        onChange={(e) => setRegConfirm(e.target.value)}
                        placeholder="请再次输入密码"
                        autoComplete="new-password"
                      />
                    </label>
                    <label className="block text-xs font-black">
                      邮箱地址
                      {emailVerifyRegister && (
                        <span className="font-bold text-ink-soft">（用于接收验证码）</span>
                      )}
                      <input
                        className="input-cute mt-1"
                        type="email"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="name@example.com"
                        autoComplete="email"
                      />
                    </label>
                    {emailVerifyRegister && (
                      <div>
                        <label className="block text-xs font-black" htmlFor="reg-code">邮箱验证码</label>
                        <div className="mt-1 flex gap-2">
                          <input
                            id="reg-code"
                            className="input-cute"
                            inputMode="numeric"
                            maxLength={6}
                            value={regCode}
                            onChange={(e) => setRegCode(e.target.value.replace(/\D/g, ""))}
                            placeholder="6 位验证码"
                            autoComplete="one-time-code"
                          />
                          <button
                            type="button"
                            className="btn-soft shrink-0 text-xs"
                            disabled={regCodeBusy || regCodeCooldown > 0 || busy}
                            onClick={() => void handleSendCode("register")}
                          >
                            {regCodeBusy ? "发送中..." : regCodeCooldown > 0 ? `${regCodeCooldown}s 后重发` : "获取验证码"}
                          </button>
                        </div>
                        {regCodeMsg && (
                          <div className="mt-1.5 rounded-2xl bg-lemon-soft px-3 py-2 text-[11px] font-bold text-ink">{regCodeMsg}</div>
                        )}
                      </div>
                    )}
                    <button type="submit" className="btn-cute w-full bg-sakura" disabled={busy}>
                      <Check size={16} /> 注册并登录
                    </button>
                  </form>
                )}

                {authTab === "reset" && (
                  <div className="mt-4">
                    {!resetEnabled ? (
                      <div className="rounded-3xl bg-cream px-4 py-8 text-center">
                        <Mascot size={72} mood="surprise" className="mx-auto" />
                        <div className="mt-2 text-base font-black">找回密码暂未开放</div>
                        <p className="mt-1 text-xs font-bold text-ink-soft">请联系管理员重置密码，或稍后再试~</p>
                      </div>
                    ) : (
                      <form onSubmit={handleReset} className="lobby-form lobby-form-reset space-y-3">
                        <p className="text-xs font-bold text-ink-soft">通过注册时绑定的邮箱验证码重置密码</p>
                        <label className="block text-xs font-black">
                          账号
                          <input
                            className="input-cute mt-1"
                            value={resetUsername}
                            onChange={(e) => setResetUsername(e.target.value)}
                            placeholder="请输入注册账号"
                            autoComplete="username"
                          />
                        </label>
                        <label className="block text-xs font-black">
                          邮箱地址
                          <input
                            className="input-cute mt-1"
                            type="email"
                            value={resetEmail}
                            onChange={(e) => setResetEmail(e.target.value)}
                            placeholder="注册时绑定的邮箱"
                            autoComplete="email"
                          />
                        </label>
                        <div>
                          <label className="block text-xs font-black" htmlFor="reset-code">邮箱验证码</label>
                          <div className="mt-1 flex gap-2">
                            <input
                              id="reset-code"
                              className="input-cute"
                              inputMode="numeric"
                              maxLength={6}
                              value={resetCode}
                              onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ""))}
                              placeholder="6 位验证码"
                              autoComplete="one-time-code"
                            />
                            <button
                              type="button"
                              className="btn-soft shrink-0 text-xs"
                              disabled={resetCodeBusy || resetCodeCooldown > 0 || busy}
                              onClick={() => void handleSendCode("reset")}
                            >
                              {resetCodeBusy ? "发送中..." : resetCodeCooldown > 0 ? `${resetCodeCooldown}s 后重发` : "获取验证码"}
                            </button>
                          </div>
                          {resetCodeMsg && (
                            <div className="mt-1.5 rounded-2xl bg-lemon-soft px-3 py-2 text-[11px] font-bold text-ink">{resetCodeMsg}</div>
                          )}
                        </div>
                        <label className="block text-xs font-black">
                          新密码
                          <input
                            className="input-cute mt-1"
                            type="password"
                            value={resetPassword}
                            onChange={(e) => setResetPassword(e.target.value)}
                            placeholder="6~64 位新密码"
                            autoComplete="new-password"
                          />
                        </label>
                        <label className="block text-xs font-black">
                          再次确认新密码
                          <input
                            className="input-cute mt-1"
                            type="password"
                            value={resetConfirm}
                            onChange={(e) => setResetConfirm(e.target.value)}
                            placeholder="请再次输入新密码"
                            autoComplete="new-password"
                          />
                        </label>
                        <button type="submit" className="btn-cute w-full bg-sakura" disabled={busy}>
                          <Check size={16} /> 重置密码
                        </button>
                        <div className="text-center text-xs font-bold">
                          <button
                            type="button"
                            className="font-black text-ink-soft hover:text-ink"
                            onClick={() => { setAuthTab("login"); setModalError(""); setProfileNotice(""); }}
                          >
                            返回登录
                          </button>
                        </div>
                      </form>
                    )}
                    {!resetEnabled && (
                      <div className="mt-3 text-center text-xs font-bold">
                        <button
                          type="button"
                          className="font-black text-ink-soft hover:text-ink"
                          onClick={() => { setAuthTab("login"); setModalError(""); setProfileNotice(""); }}
                        >
                          返回登录
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {modal === "info" && authUser && (
              <div>
                <div className="lobby-profile-card flex items-center gap-3 rounded-2xl bg-cream p-4">
                  <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-white text-3xl shadow-card">{authUser.avatar}</span>
                  <div className="min-w-0">
                    <div className="truncate text-lg font-black">{authUser.nickname}</div>
                    <div className="truncate text-xs font-bold text-ink-soft">账号：{authUser.username}</div>
                    <div className="truncate text-xs font-bold text-ink-soft">邮箱：{authUser.email || "未填写"}</div>
                  </div>
                </div>

                <form onSubmit={handleSaveProfile} className="lobby-form-stack lobby-form-profile mt-4 space-y-4">
                  <div>
                    <div className="text-xs font-black">
                      头像选择 <span className="font-bold text-ink-soft">（仅支持系统自带头像，不支持上传）</span>
                    </div>
                    <div className="lobby-avatar-grid mt-2 grid grid-cols-6 gap-2">
                      {AVATARS.map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => { setEditAvatar(a); setProfileNotice(""); }}
                          aria-label={`选择头像 ${a}`}
                          aria-pressed={editAvatar === a}
                          className={`grid h-10 w-10 place-items-center rounded-2xl border-2 text-xl transition ${editAvatar === a ? "scale-105 border-sakura bg-sakura-soft" : "border-white bg-cream"}`}
                        >
                          {a}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="block text-xs font-black" htmlFor="edit-nickname">
                    名称修改
                    <input
                      id="edit-nickname"
                      className="input-cute mt-1"
                      value={editNickname}
                      maxLength={16}
                      onChange={(e) => { setEditNickname(e.target.value); setProfileNotice(""); }}
                      placeholder="输入昵称"
                    />
                  </label>
                  {profileNotice && (
                    <div className="rounded-2xl bg-mint-soft px-4 py-2 text-xs font-black text-ink">{profileNotice}</div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" className="btn-cute flex-1 bg-sakura" disabled={busy}>
                      <Check size={16} /> 保存修改
                    </button>
                    <button type="button" className="btn-soft text-xs" disabled={busy} onClick={handleLogout}>
                      <LogOut size={14} /> 退出登录
                    </button>
                  </div>
                </form>
              </div>
            )}

            {modal === "create" && (
              <form onSubmit={handleCreate} className="lobby-form-stack lobby-form-create space-y-4">
                <div>
                  <div className="mb-2 text-xs font-black">游戏选择</div>
                  <div className="flex items-center gap-3 rounded-2xl border-2 border-sakura bg-sakura-soft/80 p-4">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white text-xs font-black text-sakura">UNO</span>
                    <div className="min-w-0">
                      <div className="text-sm font-black">UNO</div>
                      <div className="text-xs font-bold text-ink-soft">当前仅支持 UNO 卡牌</div>
                    </div>
                    <span className="tag-cute ml-auto bg-white text-ink">已选择</span>
                  </div>
                </div>

                <div>
                  <div className="mb-2 text-xs font-black">房间类型</div>
                  <div className="grid grid-cols-2 gap-3">
                    {(["normal", "party"] as RoomType[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setRoomType(t)}
                        aria-pressed={roomType === t}
                        className={`rounded-3xl border-2 p-3 text-left transition ${roomType === t ? "border-sakura bg-sakura-soft/80" : "border-white bg-cream"}`}
                      >
                        <div className="text-sm font-black">{t === "normal" ? "普通房间" : "聚会房间"}</div>
                        <div className="text-[11px] font-bold text-ink-soft">{t === "normal" ? "2~4 人 · 每人 7 张" : "5~8 人 · 双副牌每人 5 张"}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-black" htmlFor="create-password">
                    房间密码 <span className="font-bold text-ink-soft">（可选）</span>
                  </label>
                  <div className="relative mt-1">
                    <Lock className="absolute left-3 top-3 text-ink-soft" size={16} />
                    <input
                      id="create-password"
                      className="input-cute pl-9"
                      type="password"
                      maxLength={32}
                      value={createPassword}
                      onChange={(e) => setCreatePassword(e.target.value)}
                      placeholder="不设置可留空"
                      autoComplete="new-password"
                    />
                  </div>
                </div>

                <button type="submit" className="btn-cute w-full bg-sakura" disabled={busy}>
                  <Plus size={16} /> 创建并进入房间
                </button>
              </form>
            )}

            {modal === "join" && (
              <form onSubmit={handleJoin} className="space-y-4">
                <label className="block text-xs font-black" htmlFor="join-code">
                  房间号码
                  <input
                    id="join-code"
                    className="input-cute mt-1 uppercase tracking-widest"
                    maxLength={6}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="6 位房间号"
                    autoFocus
                  />
                </label>
                <div>
                  <label className="block text-xs font-black" htmlFor="join-password">
                    房间密码 <span className="font-bold text-ink-soft">（可选）</span>
                  </label>
                  <div className="relative mt-1">
                    <Lock className="absolute left-3 top-3 text-ink-soft" size={16} />
                    <input
                      id="join-password"
                      className="input-cute pl-9"
                      type="password"
                      maxLength={32}
                      value={joinPassword}
                      onChange={(e) => setJoinPassword(e.target.value)}
                      placeholder="没有密码可留空"
                      autoComplete="current-password"
                    />
                  </div>
                </div>
                <button type="submit" className="btn-cute w-full bg-sky" disabled={busy}>
                  <LogIn size={16} /> 加入房间
                </button>
              </form>
            )}

            {modalError && (
              <div className="mt-3 rounded-2xl border-2 border-sakura bg-sakura-soft px-4 py-2 text-xs font-bold text-ink">{modalError}</div>
            )}
          </div>
        </div>
      )}

      {kickedNotice && (
        <div className="modal-mask" role="presentation" onClick={() => setKickedNotice(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="kicked-title"
            className="modal-card panel-cute animate-pop"
            onClick={(e) => e.stopPropagation()}
          >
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
