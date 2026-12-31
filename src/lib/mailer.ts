/**
 * 邮件发送适配：
 * - 配置 RESEND_API_KEY + MAIL_FROM 时通过 Resend HTTP API 发送真实邮件
 * - 未配置时仅打印到服务端控制台（开发/测试环境），生产环境由业务层拒绝发送并提示管理员配置
 */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface MailStatus {
  configured: boolean;
  provider: "resend" | "console";
  from: string | null;
}

function getMailCredentials(): { apiKey: string; from: string } | null {
  const apiKey = (process.env.RESEND_API_KEY || "").trim();
  const from = (process.env.MAIL_FROM || "").trim();
  if (apiKey && from) return { apiKey, from };
  return null;
}

export function getMailStatus(): MailStatus {
  const creds = getMailCredentials();
  return creds
    ? { configured: true, provider: "resend", from: creds.from }
    : { configured: false, provider: "console", from: null };
}

export async function sendMail(message: MailMessage): Promise<{ delivered: boolean; provider: "resend" | "console" }> {
  const creds = getMailCredentials();
  if (!creds) {
    console.log(`[momo-uno][mail] To: ${message.to} | ${message.subject}\n${message.text}`);
    return { delivered: false, provider: "console" };
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${creds.apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: creds.from,
      to: [message.to],
      subject: message.subject,
      text: message.text,
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`邮件服务返回错误 (${res.status}) ${detail.slice(0, 200)}`);
  }
  return { delivered: true, provider: "resend" };
}
