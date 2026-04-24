/** Regenerate with: wrangler types */
interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  CHAT_RL: RateLimit;

  APP_NAME: string;

  // secrets
  ANTHROPIC_API_KEY: string;
  ADMIN_PASSWORD: string;
  SESSION_SECRET: string;
  IP_HASH_SALT: string;
}

interface RateLimit {
  limit: (opts: { key: string }) => Promise<{ success: boolean }>;
}
