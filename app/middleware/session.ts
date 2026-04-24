/**
 * D1-backed SessionStorage for Remix 3 on Cloudflare Workers.
 *
 * The Remix 3 SessionStorage interface is just two methods:
 *   read(cookieValue): Promise<Session>
 *   save(session): Promise<string | null>
 *
 * Destruction is NOT a separate method — it's signaled via `session.destroyed`
 * inside `save()`, where we delete the row and return an empty string to clear
 * the cookie. `session.deleteId` is set after `regenerateId()` to let us
 * clean up the old row.
 */
import { createCookie, type Cookie } from 'remix/cookie'
import { Session, createSession, type SessionStorage } from 'remix/session'
import { session } from 'remix/session-middleware'
import type { Middleware } from 'remix/fetch-router'
import { CloudflareBindings } from './cloudflare.ts'

export function createD1SessionStorage(db: D1Database): SessionStorage {
  return {
    async read(cookieValue) {
      if (!cookieValue) return createSession()
      const id = String(cookieValue)
      const row = await db
        .prepare(
          `SELECT data FROM session_store WHERE id = ? AND expires_at > datetime('now')`
        )
        .bind(id)
        .first<{ data: string }>()
      if (!row) return createSession()
      try {
        const entries = JSON.parse(row.data) as [string, unknown][]
        const data: Record<string, unknown> = {}
        for (const [k, v] of entries) data[k] = v
        return createSession(id, [data, {}])
      } catch {
        return createSession()
      }
    },

    async save(session) {
      // 1. Cleanup any previous id if we've regenerated
      if (session.deleteId) {
        await db.prepare('DELETE FROM session_store WHERE id = ?').bind(session.deleteId).run()
      }

      // 2. Destroyed sessions: remove the row, clear the cookie
      if (session.destroyed) {
        await db.prepare('DELETE FROM session_store WHERE id = ?').bind(session.id).run()
        return ''
      }

      // 3. Untouched sessions: skip the write, don't re-set the cookie
      if (!session.dirty) return null

      // 4. Dirty — upsert the row
      const [valueData] = session.data
      const entries: [string, unknown][] = Object.entries(valueData)
      const data = JSON.stringify(entries)
      await db
        .prepare(
          `INSERT INTO session_store (id, data, expires_at)
           VALUES (?, ?, datetime('now', '+30 days'))
           ON CONFLICT(id) DO UPDATE SET
             data = excluded.data,
             expires_at = excluded.expires_at`
        )
        .bind(session.id, data)
        .run()
      return session.id
    },
  }
}

/**
 * Middleware that composes session-middleware with our D1 storage and a
 * signed cookie pulling secrets from env.SESSION_SECRET.
 */
export function d1Session(): Middleware {
  return async (context, next) => {
    const { env } = context.get(CloudflareBindings)
    const cookie: Cookie = createCookie('__noah_session', {
      secrets: [env.SESSION_SECRET],
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      maxAge: 60 * 60 * 24 * 30,
      path: '/',
    })
    const storage = createD1SessionStorage(env.DB)
    return session(cookie, storage)(context, next)
  }
}

export { Session }
