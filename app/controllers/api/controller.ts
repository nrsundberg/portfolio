import type { Controller } from 'remix/fetch-router'
import Anthropic from '@anthropic-ai/sdk'
import { Session } from 'remix/session'
import type { routes } from '../../routes.ts'
import { CloudflareBindings } from '../../middleware/cloudflare.ts'
import { DB } from '../../middleware/database.ts'
import {
  browseSystemPrompt,
  BROWSE_LIMITS,
  BROWSE_MODEL,
  buildSystem,
  CHAT_LIMITS,
  CHAT_MODEL,
} from '../../utils/prompt.ts'
import { hashIp } from '../../utils/hash.ts'
import type { BrowseVerdict } from '../../data/schema.ts'
import {
  addChatMessage,
  bumpChatSessionStats,
  countBrowsesForIpToday,
  countUserTurnsForIpToday,
  isBrowseVerdict,
  logBrowseAttempt,
  upsertChatSession,
} from '../../data/queries.ts'

type ClientMessage = { role: 'user' | 'assistant'; content: string }

/**
 * Streams Claude Haiku responses back to the browser as SSE events.
 * Follows the exact pattern from demos/sse (ReadableStream, TextEncoder,
 * context.request.signal.addEventListener('abort', ...)).
 */
export default {
  actions: {
    async chat({ request, get }) {
      const { env, ctx } = get(CloudflareBindings)
      const db = get(DB)
      const session = get(Session)

      // ---- parse body ----
      // form-data-middleware only parses form-encoded bodies. For JSON POSTs
      // we still call request.json() directly — the middleware leaves it alone.
      let body: { messages?: ClientMessage[]; clientSessionId?: string }
      try {
        body = (await request.json()) as {
          messages?: ClientMessage[]
          clientSessionId?: string
        }
      } catch {
        return new Response('bad json', { status: 400 })
      }
      const messages = body.messages ?? []
      // Per-chat-window instance id. When present, use it as the chat_session
      // id so multiple open chat windows log to distinct D1 rows. Fall back to
      // the cookie-backed session id when omitted (single-instance / legacy).
      const clientSessionId =
        typeof body.clientSessionId === 'string' &&
        /^[A-Za-z0-9_-]{6,80}$/.test(body.clientSessionId)
          ? body.clientSessionId
          : null
      if (!Array.isArray(messages) || messages.length === 0) {
        return new Response('empty', { status: 400 })
      }
      const lastUser = messages[messages.length - 1]
      if (!lastUser || lastUser.role !== 'user' || typeof lastUser.content !== 'string') {
        return new Response('last message must be user', { status: 400 })
      }
      if (lastUser.content.length > CHAT_LIMITS.maxInputChars) {
        return new Response('message too long', { status: 413 })
      }
      if (messages.length > CHAT_LIMITS.maxTurnsPerSession) {
        return new Response('session turn limit — refresh to start over', { status: 429 })
      }

      // ---- rate-limit by hashed IP ----
      const ip =
        request.headers.get('cf-connecting-ip') ??
        request.headers.get('x-forwarded-for') ??
        '0.0.0.0'
      const ipHash = await hashIp(ip, env.IP_HASH_SALT)
      try {
        const { success } = await env.CHAT_RL.limit({ key: ipHash })
        if (!success) return new Response('slow down — try again in a minute', { status: 429 })
      } catch {
        // RL binding missing locally — ignore
      }

      // ---- per-IP daily budget ----
      const turnsToday = await countUserTurnsForIpToday(db, ipHash)
      if (turnsToday >= CHAT_LIMITS.maxTurnsPerIpPerDay) {
        return new Response('daily chat budget reached — email noahsundberg@gmail.com', {
          status: 429,
        })
      }

      // ---- get or create a chat session id ----
      // Prefer a per-window client-supplied id so multiple open chat instances
      // don't collide on a single cookie-backed session. Otherwise fall back
      // to the signed cookie (single-instance default).
      let sessionId: string
      if (clientSessionId) {
        sessionId = clientSessionId
      } else {
        const cookieId = session.get('chat_id') as string | undefined
        if (cookieId) {
          sessionId = cookieId
        } else {
          sessionId = crypto.randomUUID()
          session.set('chat_id', sessionId)
        }
      }

      const country =
        (request as Request & { cf?: { country?: string } }).cf?.country ?? null
      const userAgent = request.headers.get('user-agent')

      await upsertChatSession(db, {
        id: sessionId,
        ip_hash: ipHash,
        user_agent: userAgent,
        country,
        first_message: messages.length === 1 ? lastUser.content.slice(0, 200) : undefined,
      })

      // Log the user turn
      const turnIndex = messages.length - 1
      await addChatMessage(db, {
        session_id: sessionId,
        turn_index: turnIndex,
        role: 'user',
        content: lastUser.content,
        model: null,
        request_id: null,
        stop_reason: null,
        input_tokens: null,
        output_tokens: null,
        cache_read_tokens: null,
        cache_create_tokens: null,
        latency_ms: null,
        error: null,
      })

      // ---- call Claude ----
      const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
      const start = Date.now()

      let stream: Awaited<ReturnType<typeof client.messages.stream>>
      try {
        stream = await client.messages.stream({
          model: CHAT_MODEL,
          max_tokens: CHAT_LIMITS.maxTokens,
          system: buildSystem(),
          messages: messages.map((m) => ({ role: m.role, content: m.content })),
        })
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        await addChatMessage(db, {
          session_id: sessionId,
          turn_index: turnIndex + 1,
          role: 'assistant',
          content: '',
          model: CHAT_MODEL,
          request_id: null,
          stop_reason: null,
          input_tokens: null,
          output_tokens: null,
          cache_read_tokens: null,
          cache_create_tokens: null,
          latency_ms: Date.now() - start,
          error: msg,
        })
        return new Response('upstream error — try again', { status: 502 })
      }

      // ---- stream tokens as SSE ----
      const encoder = new TextEncoder()
      let collected = ''

      const readable = new ReadableStream<Uint8Array>({
        async start(controller) {
          // Handle client disconnect
          request.signal.addEventListener('abort', () => {
            try { controller.close() } catch {}
          })

          try {
            for await (const event of stream) {
              if (
                event.type === 'content_block_delta' &&
                event.delta.type === 'text_delta'
              ) {
                collected += event.delta.text
                controller.enqueue(encoder.encode('event: token\n'))
                controller.enqueue(
                  encoder.encode(`data: ${JSON.stringify({ text: event.delta.text })}\n\n`)
                )
              }
            }
            controller.enqueue(encoder.encode('event: done\ndata: {}\n\n'))
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({ msg })}\n\n`))
          } finally {
            try { controller.close() } catch {}
          }

          // Persist assistant turn in the background
          const final = await stream.finalMessage().catch(() => null)
          const usage = final?.usage
          const requestId = (stream as unknown as { request_id?: string }).request_id ?? null

          ctx.waitUntil(
            (async () => {
              await addChatMessage(db, {
                session_id: sessionId!,
                turn_index: turnIndex + 1,
                role: 'assistant',
                content: collected,
                model: CHAT_MODEL,
                request_id: requestId,
                stop_reason: final?.stop_reason ?? null,
                input_tokens: usage?.input_tokens ?? null,
                output_tokens: usage?.output_tokens ?? null,
                cache_read_tokens: usage?.cache_read_input_tokens ?? null,
                cache_create_tokens: usage?.cache_creation_input_tokens ?? null,
                latency_ms: Date.now() - start,
                error: null,
              })
              await bumpChatSessionStats(
                db,
                sessionId!,
                usage?.input_tokens ?? 0,
                usage?.output_tokens ?? 0
              )
            })()
          )
        },
      })

      return new Response(readable, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          'X-Session-Id': sessionId,
        },
      })
    },

    // ---- POST /api/browse ----
    // Vets a user-supplied URL with Claude Haiku, then (if safe) fetches the
    // page and extracts OG metadata for a preview card.
    async browse({ request, get }) {
      const { env } = get(CloudflareBindings)
      const db = get(DB)
      const session = get(Session)

      // ---- parse body ----
      let body: { url?: string }
      try {
        body = (await request.json()) as { url?: string }
      } catch {
        return json({ error: 'bad json' }, 400)
      }
      const rawUrl = typeof body.url === 'string' ? body.url.trim() : ''
      if (!rawUrl) return json({ error: 'missing url' }, 400)
      if (rawUrl.length > BROWSE_LIMITS.maxUrlChars) {
        return json({ error: 'url too long' }, 413)
      }

      // ---- rate-limit by hashed IP ----
      const ip =
        request.headers.get('cf-connecting-ip') ??
        request.headers.get('x-forwarded-for') ??
        '0.0.0.0'
      const ipHash = await hashIp(ip, env.IP_HASH_SALT)
      try {
        const { success } = await env.CHAT_RL.limit({ key: `browse:${ipHash}` })
        if (!success) return json({ error: 'slow down — try again in a minute' }, 429)
      } catch {
        // RL binding missing locally — ignore
      }

      // ---- per-IP daily budget ----
      const todayCount = await countBrowsesForIpToday(db, ipHash)
      if (todayCount >= BROWSE_LIMITS.maxBrowsesPerIpPerDay) {
        return json({ error: 'daily browse budget reached — email noahsundberg@gmail.com' }, 429)
      }

      // Carry the chat session id if present; not required.
      const sessionId = (session.get('chat_id') as string | undefined) ?? null

      // ---- URL shape validation (server-side; don't trust client) ----
      const parsed = safeParseUrl(rawUrl)
      if (!parsed.ok) {
        await logBrowseAttempt(db, {
          session_id: sessionId,
          ip_hash: ipHash,
          url: rawUrl.slice(0, BROWSE_LIMITS.maxUrlChars),
          verdict: 'blocked',
          reason: parsed.reason,
          title: null, description: null, image_url: null, status: null,
          error: null,
        })
        return json({
          verdict: 'blocked' as BrowseVerdict,
          reason: parsed.reason,
          url: rawUrl,
        })
      }
      const url = parsed.url
      const safeUrlStr = url.toString()

      // ---- Haiku safety check ----
      // Trusted-domain short-circuit: Haiku doesn't recognize Noah's own
      // projects (low web presence = "suspicious"), so a Projects-window
      // click would land on a scary warning page. For hosts we control, skip
      // the classifier entirely and call them safe.
      let verdict: BrowseVerdict = 'suspicious'
      let reason = 'could not classify'
      if (isTrustedHost(url.hostname)) {
        verdict = 'safe'
        reason = 'trusted project domain'
      } else {
        const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
        try {
          const msg = await client.messages.create({
            model: BROWSE_MODEL,
            max_tokens: BROWSE_LIMITS.maxTokens,
            system: browseSystemPrompt(),
            messages: [
              { role: 'user', content: `Classify this URL: ${safeUrlStr}` },
            ],
          })
          const text = msg.content
            .map((b) => (b.type === 'text' ? b.text : ''))
            .join('')
            .trim()
          const parsedVerdict = parseVerdict(text)
          verdict = parsedVerdict.verdict
          reason = parsedVerdict.reason
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err)
          // Surface the real error in the dev terminal so we can debug.
          console.error('[browse] Haiku classification failed:', errMsg, err)
          await logBrowseAttempt(db, {
            session_id: sessionId,
            ip_hash: ipHash,
            url: safeUrlStr,
            verdict: 'suspicious',
            reason: 'safety check unavailable',
            title: null, description: null, image_url: null, status: null,
            error: errMsg,
          })
          return json({
            verdict: 'suspicious' as BrowseVerdict,
            // Include the real error so you can see it in the UI without
            // digging into the admin log.
            reason: `safety check unavailable: ${errMsg.slice(0, 160)}`,
            url: safeUrlStr,
          })
        }
      }

      // Short-circuit: don't fetch if blocked or suspicious.
      if (verdict !== 'safe') {
        await logBrowseAttempt(db, {
          session_id: sessionId,
          ip_hash: ipHash,
          url: safeUrlStr,
          verdict,
          reason,
          title: null, description: null, image_url: null, status: null,
          error: null,
        })
        return json({ verdict, reason, url: safeUrlStr })
      }

      // ---- fetch + OG extract ----
      let status: number | null = null
      let title: string | null = null
      let description: string | null = null
      let imageUrl: string | null = null
      let fetchError: string | null = null
      try {
        const cfInit: RequestInit = {
          signal: AbortSignal.timeout(BROWSE_LIMITS.fetchTimeoutMs),
          headers: {
            'user-agent': 'noahOS-browser-preview/1.0 (+https://noah.dev)',
            accept: 'text/html,application/xhtml+xml',
          },
          redirect: 'follow',
        }
        // Workers-specific cache control: widen the RequestInit to attach `cf`.
        ;(cfInit as RequestInit & { cf?: { cacheTtl?: number } }).cf = {
          cacheTtl: BROWSE_LIMITS.cacheTtlSeconds,
        }
        const res = await fetch(safeUrlStr, cfInit)
        status = res.status
        const ct = res.headers.get('content-type') ?? ''
        if (res.ok && ct.includes('text/html')) {
          // Cap the amount of HTML we parse — OG tags live in <head>.
          const html = (await res.text()).slice(0, 300_000)
          const meta = extractMeta(html, url)
          title = meta.title
          description = meta.description
          imageUrl = meta.image
        } else if (!res.ok) {
          fetchError = `http ${res.status}`
        } else {
          fetchError = `non-html content-type: ${ct || 'unknown'}`
        }
      } catch (err) {
        fetchError = err instanceof Error ? err.message : String(err)
      }

      await logBrowseAttempt(db, {
        session_id: sessionId,
        ip_hash: ipHash,
        url: safeUrlStr,
        verdict: 'safe',
        reason,
        title, description, image_url: imageUrl, status,
        error: fetchError,
      })

      return json({
        verdict: 'safe' as BrowseVerdict,
        reason,
        url: safeUrlStr,
        status,
        title,
        description,
        image: imageUrl,
        error: fetchError,
      })
    },
  },
} satisfies Controller<typeof routes.api>

// ---------- helpers (file-local) ----------

/**
 * Hosts we trust unconditionally — bypasses the Haiku classifier. Kept in sync
 * with the `PROJECTS` array in `app/assets/desktop.tsx`. Match is case-
 * insensitive and covers subdomains (so e.g. `www.tabledeck.us` still passes).
 */
const TRUSTED_HOSTS: readonly string[] = [
  'tabledeck.us',
  'pickuproster.com',
  'basedchurchfinder.com',
  'elle-portfolio.fly.dev',
  'cliper.app',
  'sambarberfiles.com',
  // noah-dev itself, in case we ever link to a sub-page of the site
  'noah.dev',
]

function isTrustedHost(hostname: string): boolean {
  const h = hostname.toLowerCase()
  return TRUSTED_HOSTS.some((t) => h === t || h.endsWith(`.${t}`))
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/**
 * Reject anything that isn't plainly http(s), loopback, private-network, or
 * link-local. We also drop hosts without a dot (e.g. bare hostnames like
 * "router" that would resolve on a local LAN).
 */
function safeParseUrl(input: string):
  | { ok: true; url: URL }
  | { ok: false; reason: string } {
  // cheap pre-check for obviously-hostile schemes
  const lower = input.toLowerCase()
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('file:')) {
    return { ok: false, reason: 'unsupported url scheme' }
  }
  let url: URL
  try {
    url = new URL(input)
  } catch {
    return { ok: false, reason: 'not a valid url' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, reason: 'only http(s) urls are allowed' }
  }
  const host = url.hostname.toLowerCase()
  if (!host) return { ok: false, reason: 'missing hostname' }
  if (host === 'localhost' || host.endsWith('.localhost')) {
    return { ok: false, reason: 'localhost is not allowed' }
  }
  if (isPrivateHost(host)) {
    return { ok: false, reason: 'private / link-local addresses are not allowed' }
  }
  // Bare hostnames (no dot) would resolve against the local network.
  // IPv6 addresses are bracketed so they include ':'; allow those separately.
  const isIpv6 = host.startsWith('[') && host.endsWith(']')
  if (!isIpv6 && !host.includes('.')) {
    return { ok: false, reason: 'hostname must contain a dot' }
  }
  return { ok: true, url }
}

function isPrivateHost(host: string): boolean {
  if (host === '127.0.0.1' || host === '0.0.0.0' || host === '::1' || host === '[::1]') return true
  // IPv4 literal?
  const parts = host.split('.')
  if (parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p))) {
    const [a, b] = parts.map((p) => parseInt(p, 10))
    if (a === 10) return true                                // 10.0.0.0/8
    if (a === 127) return true                               // 127.0.0.0/8
    if (a === 0) return true                                 // 0.0.0.0/8
    if (a === 192 && b === 168) return true                  // 192.168.0.0/16
    if (a === 169 && b === 254) return true                  // 169.254.0.0/16 (link-local)
    if (a === 172 && b >= 16 && b <= 31) return true         // 172.16.0.0/12
  }
  return false
}

/**
 * Parse Haiku's JSON verdict. We ask for strict JSON in the rubric; be lenient
 * about leading/trailing prose just in case.
 */
function parseVerdict(text: string): { verdict: BrowseVerdict; reason: string } {
  const match = text.match(/\{[\s\S]*\}/)
  const raw = match ? match[0] : text
  try {
    const parsed = JSON.parse(raw) as { verdict?: unknown; reason?: unknown }
    const v = typeof parsed.verdict === 'string' ? parsed.verdict.toLowerCase() : ''
    const r = typeof parsed.reason === 'string' ? parsed.reason.trim() : ''
    if (isBrowseVerdict(v)) {
      return { verdict: v, reason: r.slice(0, 280) || 'no reason given' }
    }
  } catch {
    // fall through
  }
  return { verdict: 'suspicious', reason: 'classifier returned an unexpected format' }
}

/**
 * Quick meta-tag extraction. Regex-based on purpose — we don't want to pull in
 * an HTML parser dep. Gracefully handles missing tags.
 */
function extractMeta(html: string, base: URL):
  { title: string | null; description: string | null; image: string | null } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  const ogTitle = metaContent(html, /property=["']og:title["']/i)
    ?? metaContent(html, /name=["']og:title["']/i)
  const ogDesc = metaContent(html, /property=["']og:description["']/i)
    ?? metaContent(html, /name=["']og:description["']/i)
  const metaDesc = metaContent(html, /name=["']description["']/i)
  const ogImage = metaContent(html, /property=["']og:image["']/i)
    ?? metaContent(html, /name=["']og:image["']/i)

  const plainTitle = titleMatch ? decodeHtmlEntities(titleMatch[1].trim()) : null
  const title = (ogTitle ?? plainTitle)?.slice(0, 300) ?? null
  const description = (ogDesc ?? metaDesc)?.slice(0, 600) ?? null

  let image: string | null = null
  if (ogImage) {
    try {
      image = new URL(ogImage, base).toString().slice(0, 2000)
    } catch {
      image = null
    }
  }
  return { title, description, image }
}

/**
 * Find a <meta ... content="..."> where the attrs match the given key-regex.
 * Handles content="" first and content='' by scanning the whole tag.
 */
function metaContent(html: string, attrMatcher: RegExp): string | null {
  const tagRegex = /<meta\b[^>]*>/gi
  let m: RegExpExecArray | null
  while ((m = tagRegex.exec(html)) !== null) {
    const tag = m[0]
    if (!attrMatcher.test(tag)) continue
    const contentMatch = tag.match(/content\s*=\s*"([^"]*)"/i)
      ?? tag.match(/content\s*=\s*'([^']*)'/i)
    if (contentMatch) return decodeHtmlEntities(contentMatch[1].trim())
  }
  return null
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => {
      const code = parseInt(d, 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : ''
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      const code = parseInt(h, 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : ''
    })
}
