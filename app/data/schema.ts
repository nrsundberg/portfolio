/**
 * Type shapes matching the D1 tables defined in migrations/0001_initial.sql.
 * We don't use data-table (Node-only) — these are just TS types for query results.
 */

export interface Visit {
  id: number
  ts: string
  ip_hash: string
  user_agent: string | null
  path: string
  referrer: string | null
  country: string | null
  city: string | null
  is_bot: number
}

export interface ChatSession {
  id: string
  started_at: string
  last_at: string
  ip_hash: string
  user_agent: string | null
  country: string | null
  msg_count: number
  input_tokens: number
  output_tokens: number
  first_message: string | null
}

export interface ChatMessage {
  id: number
  session_id: string
  turn_index: number
  role: 'user' | 'assistant' | 'system'
  content: string
  ts: string
  model: string | null
  request_id: string | null
  stop_reason: string | null
  input_tokens: number | null
  output_tokens: number | null
  cache_read_tokens: number | null
  cache_create_tokens: number | null
  latency_ms: number | null
  error: string | null
}

export interface SessionStoreRow {
  id: string
  data: string
  expires_at: string
}

export type BrowseVerdict = 'safe' | 'suspicious' | 'blocked'

export interface BrowseLog {
  id: number
  ts: string
  session_id: string | null
  ip_hash: string
  url: string
  verdict: BrowseVerdict
  reason: string | null
  title: string | null
  description: string | null
  image_url: string | null
  status: number | null
  error: string | null
}
