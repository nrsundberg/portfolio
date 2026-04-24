/**
 * Exposes Cloudflare D1 via a ContextKey so controllers can do `context.get(DB)`.
 * This is a Workers-native alternative to the `data-table-sqlite` adapter
 * (which uses better-sqlite3 and doesn't run on Workers).
 */
import { createContextKey, type Middleware } from 'remix/fetch-router'
import { CloudflareBindings } from './cloudflare.ts'

export const DB = createContextKey<D1Database>()

type SetDatabaseContextTransform = readonly [readonly [typeof DB, D1Database]]

export function loadDatabase(): Middleware<any, any, SetDatabaseContextTransform> {
  return async (context, next) => {
    const { env } = context.get(CloudflareBindings)
    context.set(DB, env.DB)
    return next()
  }
}
