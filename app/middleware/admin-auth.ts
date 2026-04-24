/**
 * Guard for /admin routes. Reads the session, checks the `admin` flag, and
 * redirects to /admin/login if absent.
 */
import type { Middleware } from 'remix/fetch-router'
import { redirect } from 'remix/response/redirect'
import { Session } from 'remix/session'

export function requireAdmin(): Middleware {
  return async (context, next) => {
    const session = context.get(Session)
    if (!session.get('admin')) {
      throw redirect('/admin/login')
    }
    return next()
  }
}
