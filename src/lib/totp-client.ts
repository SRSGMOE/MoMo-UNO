/**
 * 浏览器端 TOTP 计算（Web Crypto，RFC 6238 / HMAC-SHA1 / 30s / 6 位）。
 * 仅用于在管理员登录页根据默认密钥 114514 自动填入当前验证码；
 * 服务端始终独立校验，前端不参与鉴权决策。
 */
export async function generateTotpCode(secret: string, now = Date.now()): Promise<string> {
  const step = Math.floor(now / 30_000);
  const counter = new Uint8Array(8);
  new DataView(counter.buffer).setUint32(4, step >>> 0, false); // 大端 64 位计数器

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
  const offset = mac[mac.length - 1] & 0x0f;
  const binary =
    ((mac[offset] & 0x7f) << 24) |
    (mac[offset + 1] << 16) |
    (mac[offset + 2] << 8) |
    mac[offset + 3];
  return String(binary % 1_000_000).padStart(6, "0");
}
