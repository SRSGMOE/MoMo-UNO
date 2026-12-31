"use client";

export function getClientId(): string {
  if (typeof window === "undefined") return "";
  const key = "momo_client_id";
  let id = window.localStorage.getItem(key);
  if (!id || !/^[a-zA-Z0-9_-]{6,64}$/.test(id)) {
    id = "p_" + (crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^a-zA-Z0-9_-]/g, "");
    window.localStorage.setItem(key, id);
  }
  return id;
}

export function getProfile(): { name: string; avatar: string } {
  if (typeof window === "undefined") return { name: "小玩家", avatar: "🌸" };
  return {
    name: window.localStorage.getItem("momo_name") || "小玩家",
    avatar: window.localStorage.getItem("momo_avatar") || "🌸",
  };
}

export function saveProfile(name: string, avatar: string) {
  window.localStorage.setItem("momo_name", name.trim().slice(0, 16) || "小玩家");
  window.localStorage.setItem("momo_avatar", avatar);
}

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "content-type": "application/json",
      "x-client-id": getClientId(),
      ...(init.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data.error || `请求失败 (${res.status})`, data.code || "UNKNOWN", res.status);
  }
  return data as T;
}

export function wsUrl(code: string, clientId: string): string {
  const override = process.env.NEXT_PUBLIC_WS_URL;
  if (override) return `${override.replace(/\/$/, "")}?code=${encodeURIComponent(code)}&clientId=${encodeURIComponent(clientId)}`;
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/api/ws?code=${encodeURIComponent(code)}&clientId=${encodeURIComponent(clientId)}`;
}
