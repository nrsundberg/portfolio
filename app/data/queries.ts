/**
 * Typed D1 query helpers. One-statement queries, no ORM.
 */
import type { BrowseLog, BrowseVerdict, ChatMessage, ChatSession, Visit } from './schema.ts'

// ---------- visits ----------
export async function getVisitStats(db: D1Database, days = 30) {
  const r = await db
    .prepare(
      `SELECT COUNT(*) as total,
              COUNT(DISTINCT ip_hash) as unique_visitors,
              COUNT(CASE WHEN is_bot = 1 THEN 1 END) as bots
       FROM visits
       WHERE ts >= datetime('now', '-' || ? || ' days')`
    )
    .bind(days)
    .first<{ total: number; unique_visitors: number; bots: number }>()
  return r ?? { total: 0, unique_visitors: 0, bots: 0 }
}

export async function getVisitsByDay(db: D1Database, days = 30) {
  const r = await db
    .prepare(
      `SELECT DATE(ts) as day, COUNT(*) as visits, COUNT(DISTINCT ip_hash) as unique_visitors
       FROM visits WHERE ts >= datetime('now', '-' || ? || ' days') AND is_bot = 0
       GROUP BY day ORDER BY day DESC`
    )
    .bind(days)
    .all<{ day: string; visits: number; unique_visitors: number }>()
  return r.results
}

export async function getTopPaths(db: D1Database, days = 30, limit = 10) {
  const r = await db
    .prepare(
      `SELECT path, COUNT(*) as hits FROM visits
       WHERE ts >= datetime('now', '-' || ? || ' days') AND is_bot = 0
       GROUP BY path ORDER BY hits DESC LIMIT ?`
    )
    .bind(days, limit)
    .all<{ path: string; hits: number }>()
  return r.results
}

export async function getTopCountries(db: D1Database, days = 30, limit = 10) {
  const r = await db
    .prepare(
      `SELECT country, COUNT(*) as hits FROM visits
       WHERE ts >= datetime('now', '-' || ? || ' days') AND country IS NOT NULL AND is_bot = 0
       GROUP BY country ORDER BY hits DESC LIMIT ?`
    )
    .bind(days, limit)
    .all<{ country: string; hits: number }>()
  return r.results
}

export async function getRecentVisits(db: D1Database, limit = 100) {
  const r = await db
    .prepare(
      `SELECT id, ts, path, country, city, user_agent, is_bot, referrer
       FROM visits ORDER BY ts DESC LIMIT ?`
    )
    .bind(limit)
    .all<Pick<Visit, 'id' | 'ts' | 'path' | 'country' | 'city' | 'user_agent' | 'is_bot' | 'referrer'>>()
  return r.results
}

// ---------- chats ----------
export async function upsertChatSession(
  db: D1Database,
  opts: {
    id: string
    ip_hash: string
    user_agent: string | null
    country: string | null
    first_message?: string
  }
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO chat_sessions (id, ip_hash, user_agent, country, first_message)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         last_at = datetime('now'),
         user_agent = COALESCE(chat_sessions.user_agent, excluded.user_agent),
         country = COALESCE(chat_sessions.country, excluded.country),
         first_message = COALESCE(chat_sessions.first_message, excluded.first_message)`
    )
    .bind(opts.id, opts.ip_hash, opts.user_agent, opts.country, opts.first_message ?? null)
    .run()
}

export async function addChatMessage(
  db: D1Database,
  m: Omit<ChatMessage, 'id' | 'ts'>
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO chat_messages (
        session_id, turn_index, role, content, model, request_id,
        stop_reason, input_tokens, output_tokens,
        cache_read_tokens, cache_create_tokens, latency_ms, error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      m.session_id, m.turn_index, m.role, m.content, m.model, m.request_id,
      m.stop_reason, m.input_tokens, m.output_tokens,
      m.cache_read_tokens, m.cache_create_tokens, m.latency_ms, m.error
    )
    .run()
}

export async function bumpChatSessionStats(
  db: D1Database, sessionId: string, inputTokens: number, outputTokens: number
) {
  await db
    .prepare(
      `UPDATE chat_sessions SET msg_count = msg_count + 2,
         input_tokens = input_tokens + ?, output_tokens = output_tokens + ?, last_at = datetime('now')
       WHERE id = ?`
    )
    .bind(inputTokens, outputTokens, sessionId)
    .run()
}

export async function countUserTurnsForIpToday(db: D1Database, ipHash: string): Promise<number> {
  const r = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM chat_messages
       WHERE role = 'user' AND ts >= datetime('now', '-1 day')
         AND session_id IN (SELECT id FROM chat_sessions WHERE ip_hash = ?)`
    )
    .bind(ipHash)
    .first<{ n: number }>()
  return r?.n ?? 0
}

export async function getChatStats(db: D1Database, days = 30) {
  const r = await db
    .prepare(
      `SELECT COUNT(DISTINCT id) as sessions, SUM(msg_count) as messages,
              SUM(input_tokens) as input_tokens, SUM(output_tokens) as output_tokens
       FROM chat_sessions WHERE started_at >= datetime('now', '-' || ? || ' days')`
    )
    .bind(days)
    .first<{ sessions: number; messages: number; input_tokens: number; output_tokens: number }>()
  return r ?? { sessions: 0, messages: 0, input_tokens: 0, output_tokens: 0 }
}

export async function getRecentChats(db: D1Database, limit = 50) {
  const r = await db
    .prepare(
      `SELECT id, started_at, last_at, country, msg_count, input_tokens, output_tokens, first_message
       FROM chat_sessions ORDER BY last_at DESC LIMIT ?`
    )
    .bind(limit)
    .all<Pick<ChatSession,
      'id' | 'started_at' | 'last_at' | 'country' | 'msg_count' | 'input_tokens' | 'output_tokens' | 'first_message'
    >>()
  return r.results
}

export async function getChatMessages(db: D1Database, sessionId: string) {
  const r = await db
    .prepare(`SELECT * FROM chat_messages WHERE session_id = ? ORDER BY turn_index ASC`)
    .bind(sessionId)
    .all<ChatMessage>()
  return r.results
}

// ---------- browse log ----------
export async function logBrowseAttempt(
  db: D1Database,
  row: Omit<BrowseLog, 'id' | 'ts'>
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO browse_log (
        session_id, ip_hash, url, verdict, reason,
        title, description, image_url, status, error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      row.session_id, row.ip_hash, row.url, row.verdict, row.reason,
      row.title, row.description, row.image_url, row.status, row.error
    )
    .run()
}

export async function countBrowsesForIpToday(db: D1Database, ipHash: string): Promise<number> {
  const r = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM browse_log
       WHERE ip_hash = ? AND ts >= datetime('now', '-1 day')`
    )
    .bind(ipHash)
    .first<{ n: number }>()
  return r?.n ?? 0
}

export async function getRecentBrowses(db: D1Database, limit = 100) {
  const r = await db
    .prepare(
      `SELECT id, ts, session_id, url, verdict, reason, title, description, image_url, status, error
       FROM browse_log ORDER BY ts DESC LIMIT ?`
    )
    .bind(limit)
    .all<Pick<BrowseLog,
      'id' | 'ts' | 'session_id' | 'url' | 'verdict' | 'reason' |
      'title' | 'description' | 'image_url' | 'status' | 'error'
    >>()
  return r.results
}

export async function getBrowseStats(db: D1Database, days = 30) {
  const r = await db
    .prepare(
      `SELECT
         COUNT(*) as total,
         SUM(CASE WHEN verdict = 'safe' THEN 1 ELSE 0 END) as safe,
         SUM(CASE WHEN verdict = 'suspicious' THEN 1 ELSE 0 END) as suspicious,
         SUM(CASE WHEN verdict = 'blocked' THEN 1 ELSE 0 END) as blocked
       FROM browse_log
       WHERE ts >= datetime('now', '-' || ? || ' days')`
    )
    .bind(days)
    .first<{ total: number; safe: number; suspicious: number; blocked: number }>()
  return r ?? { total: 0, safe: 0, suspicious: 0, blocked: 0 }
}

export function isBrowseVerdict(v: string): v is BrowseVerdict {
  return v === 'safe' || v === 'suspicious' || v === 'blocked'
}
