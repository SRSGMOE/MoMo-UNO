/** 前后端共享的默认配置常量（不依赖 Node.js API，可安全引入客户端组件） */
export const DEV_SESSION_SECRET = "dev-only-secret-change-me";
export const DEFAULT_ADMIN_PASSWORD = "momouno";
export const DEFAULT_ADMIN_TOTP_SECRET = "114514";
/** 兼容旧测试/外部引用 */
export const DEV_ADMIN_PASSWORD = DEFAULT_ADMIN_PASSWORD;
