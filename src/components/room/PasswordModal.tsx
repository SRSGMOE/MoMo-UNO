"use client";

import { useEffect, useRef, useState } from "react";
import { KeyRound, X } from "lucide-react";
import clsx from "clsx";

/**
 * 设置 / 修改房间密码的二次确认弹框。
 * onConfirm 返回 null 表示保存成功，返回字符串表示失败原因（弹框保持打开并展示错误）。
 */
export function PasswordModal({
  hasPassword,
  onCancel,
  onConfirm,
}: {
  hasPassword: boolean;
  onCancel: () => void;
  onConfirm: (password: string | null) => Promise<string | null>;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onCancel]);

  const submit = async (password: string | null) => {
    if (busy) return;
    if (password !== null) {
      const clean = password.trim();
      if (!clean) {
        setError("请输入新密码，或点击「取消密码」");
        return;
      }
      if (clean.length > 32) {
        setError("密码最多 32 位");
        return;
      }
    }
    setBusy(true);
    setError("");
    try {
      const err = await onConfirm(password === null ? null : password.trim());
      if (err) setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-mask" role="presentation" onClick={() => { if (!busy) onCancel(); }}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="password-modal-title"
        className="modal-card panel-cute password-modal animate-pop"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void submit(value);
        }}
      >
        <div className="password-icon" aria-hidden="true">
          <KeyRound size={26} />
        </div>
        <h3 id="password-modal-title" className="password-title">
          {hasPassword ? "修改房间密码" : "设置房间密码"}
        </h3>
        <p className="password-sub">
          {hasPassword
            ? "输入新密码保存后立即生效，新玩家需输入新密码才能加入。"
            : "设置后，新玩家需要输入密码才能加入这个房间。"}
        </p>
        <input
          ref={inputRef}
          type="text"
          className="password-input"
          value={value}
          maxLength={32}
          autoComplete="off"
          spellCheck={false}
          placeholder={hasPassword ? "输入新密码" : "请输入房间密码"}
          aria-label="房间密码"
          disabled={busy}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError("");
          }}
        />
        {hasPassword && (
          <p className="password-hint">想取消密码保护，请点击下方「取消密码」。</p>
        )}
        {error && <p className="password-error" role="alert">{error}</p>}
        <div className="password-actions">
          <button type="button" className="btn-soft text-xs" disabled={busy} onClick={onCancel}>
            再想想
          </button>
          {hasPassword && (
            <button
              type="button"
              className={clsx("btn-soft text-xs password-clear")}
              disabled={busy}
              onClick={() => void submit(null)}
            >
              取消密码
            </button>
          )}
          <button type="submit" className="btn-cute bg-mint text-xs" disabled={busy}>
            {busy ? "保存中…" : hasPassword ? "保存密码" : "设置密码"}
          </button>
        </div>
        <button type="button" className="password-close" onClick={onCancel} aria-label="关闭" disabled={busy}>
          <X size={14} />
        </button>
      </form>
    </div>
  );
}
