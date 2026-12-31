import crypto from "crypto";

export function generateTotp(secret: string, now = Date.now()): string {
  const step = Math.floor(now / 30_000);
  const counter = Buffer.alloc(8);
  counter.writeUInt32BE(step >>> 0, 4);
  const hmac = crypto.createHmac("sha1", secret).update(counter).digest();
  const index = hmac[hmac.length - 1] & 0x0f;
  return ((hmac.readUInt32BE(index) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}
