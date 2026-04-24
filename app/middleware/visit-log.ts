/**
 * Logs page visits to D1 via ctx.waitUntil — non-blocking.
 */
import type { Middleware } from 'remix/fetch-router'
import { CloudflareBindings } from './cloudflare.ts'
import { hashIp } from '../utils/hash.ts'

const BOT_REGEX =
  /(bot|crawler|spider|slurp|bingpreview|facebookexternalhit|linkedinbot|headless|curl|wget|python-requests|node-fetch|lighthouse|pagespeed)/i

function isBot(userAgent: string | null): boolean {
  if (!userAgent) return true
  return BOT_REGEX.test(userAgent)
}

export function visitLog(): Middleware {
  return async (context, next) => {
    const response = await next()
    // Only log GETs on non-asset, non-API paths
    const req = context.request
    const url = new URL(req.url)
    const shouldLog =
      req.method === 'GET' &&
      !url.pathname.startsWith('/assets') &&
      !url.pathname.startsWith('/api') &&
      !url.pathname.startsWith('/admin')

    if (shouldLog) {
      const { env, ctx } = context.get(CloudflareBindings)
      ctx.waitUntil(logVisit(env, req, url.pathname))
    }
    return response
  }
}

async function logVisit(env: Env, request: Request, path: string) {
  try {
    const headers = request.headers
    const ip =
      headers.get('cf-connecting-ip') ??
      headers.get('x-forwarded-for') ??
      '0.0.0.0'
    const userAgent = headers.get('user-agent')
    const referrer = headers.get('referer')
    const cf = (request as Request & { cf?: { country?: string; city?: string } }).cf
    const country = cf?.country ?? null
    const city = cf?.city ?? null
    const ip_hash = await hashIp(ip, env.IP_HASH_SALT)

    await env.DB
      .prepare(
        `INSERT INTO visits (ip_hash, user_agent, path, referrer, country, city, is_bot)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(ip_hash, userAgent, path, referrer, country, city, isBot(userAgent) ? 1 : 0)
      .run()
  } catch (err) {
    console.error('visit log failed:', err)
  }
}
