#!/usr/bin/env node
/**
 * 一键自动配置 MoMo UNO 的 Vercel 环境变量。
 *
 * 前置：已安装 Vercel CLI (npm i -g vercel)、已 vercel login、已 vercel link
 * 用法：
 *   npm run setup:vercel -- --dry-run         # 仅预览计划，不改动云端
 *   npm run setup:vercel                      # 安装 Upstash + 自动写入密钥
 *   npm run setup:vercel -- --skip-install    # 已在 Marketplace 安装 Upstash
 *   npm run setup:vercel -- --deploy          # 配置后自动 vercel --prod
 *   npm run setup:vercel -- --reset-secrets   # 强制重置管理员密码、TOTP 与密钥
 */

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";

const argv = new Set(process.argv.slice(2));
const DRY_RUN = argv.has("--dry-run");
const SKIP_INSTALL = argv.has("--skip-install");
const DEPLOY = argv.has("--deploy");
const RESET_SECRETS = argv.has("--reset-secrets");

const PULLED_FILE = ".env.vercel-pulled";
const AUTO_FILE = ".env.vercel-auto";
const WINDOWS = process.platform === "win32";

function fail(message) {
  console.error(`\n[setup:vercel] ${message}\n`);
  process.exit(1);
}

function run(cmd, args, { capture = false, soft = false } = {}) {
  const res = spawnSync(cmd, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    shell: WINDOWS,
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
  });
  if (res.error) {
    if (soft) return null;
    fail(`无法执行 ${cmd}：${res.error.message}`);
  }
  if (res.status !== 0) {
    if (soft) return null;
    fail(`${cmd} ${args.join(" ")} 执行失败（退出码 ${res.status}）`);
  }
  return capture ? (res.stdout || "") : true;
}

function parseEnvFile(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)?\s*$/);
    if (!m) continue;
    let value = (m[2] ?? "").trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[m[1]] = value;
  }
  return out;
}

function formatEnvFile(env) {
  return Object.entries(env)
    .map(([key, value]) => {
      const escaped = String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      return `${key}="${escaped}"`;
    })
    .join("\n") + "\n";
}

const DEFAULT_ADMIN_PASSWORD = "momouno";
const DEFAULT_ADMIN_TOTP_SECRET = "114514";

function existingProductionEnvNames(vercelCmd) {
  const raw = run(vercelCmd, ["env", "list", "--environment", "production", "--json"], { capture: true, soft: true });
  if (!raw) return new Set();
  try {
    const data = JSON.parse(raw);
    const list = Array.isArray(data) ? data : (data.envs || data.variables || []);
    return new Set(list.map((x) => x.key || x.name).filter(Boolean));
  } catch {
    return new Set();
  }
}

function cleanup() {
  for (const file of [PULLED_FILE, AUTO_FILE]) {
    try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch { /* 忽略清理失败 */ }
  }
}

if (DRY_RUN) {
  console.log("\n[setup:vercel] 预览模式（不会修改云端，也不会输出密钥）");
  console.log(" 1. vercel install upstash/upstash-kv --billing-plan free（自动注入 KV_REST_API_* / REDIS_URL）");
  console.log(" 2. vercel env pull 读取注入的 Redis 凭据");
  console.log(" 3. 自动生成并写入：UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN / UPSTASH_REDIS_TCP_URL");
  console.log(` 4. 自动写入默认管理员：ADMIN_PASSWORD=${DEFAULT_ADMIN_PASSWORD} / ADMIN_TOTP_SECRET=${DEFAULT_ADMIN_TOTP_SECRET}（已存在的不会覆盖）`);
  console.log(" 5. 自动生成并写入：SESSION_SECRET / CRON_SECRET（已存在的不会覆盖）");
  console.log(" 6. 可选执行 vercel --prod");
  console.log(" 代码层同时兼容 KV_REST_API_* 与 UPSTASH_REDIS_REST_*，无需手动加别名。\n");
  process.exit(0);
}

if (!fs.existsSync(".vercel/project.json")) {
  fail("尚未关联 Vercel 项目，请先运行 `vercel link`（或 `vercel`）完成关联后再执行本脚本");
}

const vercelCmd = WINDOWS ? "vercel.cmd" : "vercel";
const versionText = run(vercelCmd, ["--version"], { capture: true, soft: true }) || "";
const major = Number((versionText.match(/(\d+)\./) || [])[1] || 0);
if (!major) fail("未找到 Vercel CLI，请先执行 `npm i -g vercel`");
if (major < 69) fail(`Vercel CLI 版本过低（当前 ${versionText.trim()}），批量写入需要 >= 69，请先执行 \`npm i -g vercel@latest\``);

try {
  if (!SKIP_INSTALL) {
    console.log("\n[setup:vercel] 1/4 安装 Upstash Redis（Free，区域请与 vercel.json 的 regions 保持一致，默认 sin1 新加坡）...");
    const installed = run(vercelCmd, [
      "install", "upstash/upstash-kv",
      "--name", "momo-uno-redis",
      "--billing-plan", "free",
      "-e", "production", "-e", "preview", "-e", "development",
      "--yes",
    ], { soft: true });
    if (!installed) {
      fail("自动安装 Upstash 失败：可在 Vercel 控制台 Marketplace 手动安装 Upstash Redis 并连接项目，然后带 --skip-install 重跑本脚本");
    }
  } else {
    console.log("\n[setup:vercel] 1/4 跳过 Upstash 安装（--skip-install）");
  }

  console.log("[setup:vercel] 2/4 拉取 Marketplace 注入的环境变量...");
  if (fs.existsSync(PULLED_FILE)) fs.unlinkSync(PULLED_FILE);
  run(vercelCmd, ["env", "pull", PULLED_FILE]);
  const pulled = parseEnvFile(fs.readFileSync(PULLED_FILE, "utf8"));

  const restUrl = pulled.KV_REST_API_URL || pulled.UPSTASH_REDIS_REST_URL || "";
  const restToken = pulled.KV_REST_API_TOKEN || pulled.UPSTASH_REDIS_REST_TOKEN || "";
  const tcpUrl = [
    pulled.UPSTASH_REDIS_TCP_URL,
    pulled.REDIS_URL,
    pulled.KV_REDIS_TCP_URL,
  ].find((v) => /^rediss?:\/\//i.test(v || "")) || "";

  if (!restUrl || !restToken) {
    fail("未读到 Upstash REST 凭据，请在 Vercel Marketplace 确认 Upstash 已连接到本项目，或以 --skip-install 重跑");
  }
  if (!tcpUrl) {
    console.warn("[setup:vercel] 警告：未检测到 TCP 地址，WebSocket 跨实例广播将降级为单实例；可在 Upstash 控制台复制 TCP URL 后手动设置 UPSTASH_REDIS_TCP_URL");
  }

  console.log("[setup:vercel] 3/4 生成并写入环境变量...");
  const existing = RESET_SECRETS ? new Set() : existingProductionEnvNames(vercelCmd);
  const envToSet = {
    UPSTASH_REDIS_REST_URL: restUrl,
    UPSTASH_REDIS_REST_TOKEN: restToken,
  };
  if (tcpUrl) envToSet.UPSTASH_REDIS_TCP_URL = tcpUrl;

  let appliedDefaults = false;
  if (RESET_SECRETS || !existing.has("ADMIN_PASSWORD")) {
    envToSet.ADMIN_PASSWORD = DEFAULT_ADMIN_PASSWORD;
    appliedDefaults = true;
  }
  if (RESET_SECRETS || !existing.has("ADMIN_TOTP_SECRET")) {
    envToSet.ADMIN_TOTP_SECRET = DEFAULT_ADMIN_TOTP_SECRET;
    appliedDefaults = true;
  }
  if (RESET_SECRETS || !existing.has("SESSION_SECRET")) {
    envToSet.SESSION_SECRET = crypto.randomBytes(32).toString("base64url");
  }
  if (RESET_SECRETS || !existing.has("CRON_SECRET")) {
    envToSet.CRON_SECRET = crypto.randomBytes(24).toString("base64url");
  }

  fs.writeFileSync(AUTO_FILE, formatEnvFile(envToSet), "utf8");
  run(vercelCmd, [
    "env", "set", "--file", AUTO_FILE,
    "--environment", "production,preview,development",
    "--force",
  ]);

  console.log("[setup:vercel] 4/4 完成。已同步变量：" + Object.keys(envToSet).join(", "));
  if (appliedDefaults) {
    console.log("\n============================================================");
    console.log(" 初始管理员账号：admin");
    console.log(` 初始管理员密码：${DEFAULT_ADMIN_PASSWORD}`);
    console.log(` 初始 TOTP 密钥：${DEFAULT_ADMIN_TOTP_SECRET}（登录页会自动填入当前验证码）`);
    console.log(" 建议上线后在 /admin 修改密码，并同步更新 ADMIN_PASSWORD / ADMIN_TOTP_SECRET。");
    console.log("============================================================\n");
  } else {
    console.log(" 已保留现有管理员密码 / TOTP / SESSION_SECRET / CRON_SECRET，未覆盖。\n");
  }

  if (DEPLOY) {
    console.log("[setup:vercel] 正在执行 vercel --prod ...");
    run(vercelCmd, ["--prod"]);
  } else {
    console.log("[setup:vercel] 现在运行 `vercel --prod` 即可部署。");
  }
} finally {
  cleanup();
}
