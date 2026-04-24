import type { Controller } from 'remix/fetch-router'
import { Session } from 'remix/session'
import { redirect } from 'remix/response/redirect'
import type { routes } from '../../routes.ts'
import { CloudflareBindings } from '../../middleware/cloudflare.ts'
import { DB } from '../../middleware/database.ts'
import { render } from '../../utils/render.tsx'
import { AdminShell } from '../../ui/admin-shell.tsx'
import { Document } from '../../ui/document.tsx'
import {
  getBrowseStats,
  getChatMessages,
  getChatStats,
  getRecentBrowses,
  getRecentChats,
  getRecentVisits,
  getTopCountries,
  getTopPaths,
  getVisitStats,
  getVisitsByDay,
} from '../../data/queries.ts'

function isLoggedIn(session: import('remix/session').Session): boolean {
  return Boolean(session.get('admin'))
}

function requireLogin(session: import('remix/session').Session) {
  if (!isLoggedIn(session)) throw redirect('/admin/login')
}

export default {
  actions: {
    // ---- GET /admin ----
    async index({ get }) {
      const session = get(Session)
      requireLogin(session)
      const db = get(DB)
      const [visits, byDay, paths, countries, chats, recentChats, browses] = await Promise.all([
        getVisitStats(db, 30),
        getVisitsByDay(db, 30),
        getTopPaths(db, 30, 8),
        getTopCountries(db, 30, 8),
        getChatStats(db, 30),
        getRecentChats(db, 10),
        getBrowseStats(db, 30),
      ])
      return render(<OverviewPage visits={visits} byDay={byDay} paths={paths} countries={countries} chats={chats} recentChats={recentChats} browses={browses} />)
    },

    // ---- GET /admin/login ----
    login({ get }) {
      const session = get(Session)
      if (isLoggedIn(session)) return redirect('/admin')
      return render(<LoginPage />)
    },

    // ---- POST /admin/login ----
    async loginSubmit({ get }) {
      const { env } = get(CloudflareBindings)
      const session = get(Session)
      // form-data-middleware already parsed and cached it; don't call
      // request.formData() again — the body is already consumed.
      const formData = get(FormData)
      const password = String(formData.get('password') ?? '')

      const expected = env.ADMIN_PASSWORD ?? ''
      if (password.length !== expected.length) {
        await new Promise((r) => setTimeout(r, 180))
        return render(<LoginPage error="incorrect password" />, { status: 401 })
      }
      let diff = 0
      for (let i = 0; i < password.length; i++) {
        diff |= password.charCodeAt(i) ^ expected.charCodeAt(i)
      }
      if (diff !== 0) {
        await new Promise((r) => setTimeout(r, 180))
        return render(<LoginPage error="incorrect password" />, { status: 401 })
      }
      session.regenerateId()
      session.set('admin', true)
      return redirect('/admin')
    },

    // ---- POST /admin/logout ----
    logout({ get }) {
      const session = get(Session)
      session.destroy()
      return redirect('/admin/login')
    },

    // ---- GET /admin/visits ----
    async visits({ get }) {
      const session = get(Session)
      requireLogin(session)
      const db = get(DB)
      const visits = await getRecentVisits(db, 300)
      return render(<VisitsPage visits={visits} />)
    },

    // ---- GET /admin/chats ----
    async chatsIndex({ get }) {
      const session = get(Session)
      requireLogin(session)
      const db = get(DB)
      const chats = await getRecentChats(db, 200)
      return render(<ChatsListPage chats={chats} />)
    },

    // ---- GET /admin/chats/:sessionId ----
    async chatShow({ get, params }) {
      const session = get(Session)
      requireLogin(session)
      const db = get(DB)
      const messages = await getChatMessages(db, params.sessionId)
      return render(<ChatDetailPage sessionId={params.sessionId} messages={messages} />)
    },

    // ---- GET /admin/browses ----
    async browses({ get }) {
      const session = get(Session)
      requireLogin(session)
      const db = get(DB)
      const browses = await getRecentBrowses(db, 300)
      return render(<BrowsesPage browses={browses} />)
    },
  },
} satisfies Controller<typeof routes.admin>

// ---------- page components ----------

interface OverviewProps {
  visits: { total: number; unique_visitors: number; bots: number }
  byDay: { day: string; visits: number; unique_visitors: number }[]
  paths: { path: string; hits: number }[]
  countries: { country: string | null; hits: number }[]
  chats: { sessions: number; messages: number; input_tokens: number; output_tokens: number }
  recentChats: { id: string; started_at: string; country: string | null; msg_count: number; input_tokens: number; output_tokens: number; first_message: string | null }[]
  browses: { total: number; safe: number; suspicious: number; blocked: number }
}

function OverviewPage() {
  return (props: OverviewProps) => {
    const inCost = ((props.chats.input_tokens ?? 0) / 1_000_000) * 1.0
    const outCost = ((props.chats.output_tokens ?? 0) / 1_000_000) * 5.0
    const costStr = `$${(inCost + outCost).toFixed(3)}`
    const maxDaily = Math.max(1, ...props.byDay.map((d) => d.visits))

    return (
      <AdminShell active="overview">
        <div class="stat-grid">
          <Stat k="visits · 30d" v={fmt(props.visits.total)} sub={`${fmt(props.visits.unique_visitors)} unique · ${fmt(props.visits.bots)} bots`} />
          <Stat k="chats · 30d" v={fmt(props.chats.sessions)} sub={`${fmt(props.chats.messages)} messages`} />
          <Stat k="tokens · 30d" v={fmt((props.chats.input_tokens ?? 0) + (props.chats.output_tokens ?? 0))} sub={`in ${fmt(props.chats.input_tokens ?? 0)} · out ${fmt(props.chats.output_tokens ?? 0)}`} />
          <Stat
            k="browses · 30d"
            v={fmt(props.browses.total)}
            sub={`safe ${fmt(props.browses.safe)} · susp ${fmt(props.browses.suspicious)} · blocked ${fmt(props.browses.blocked)}`}
          />
          <Stat k="est. anthropic cost" v={costStr} sub="haiku 4.5 · uncached · rough" />
        </div>

        <h2 style="font-family:var(--serif);font-weight:400;font-size:1.4rem;margin:2rem 0 .75rem">visits by day</h2>
        <div style={`display:grid;grid-template-columns:repeat(${props.byDay.length || 1},1fr);gap:4px;align-items:end;height:120px;background:white;border:1px solid #dfdbce;border-radius:10px;padding:1rem`}>
          {props.byDay.length === 0
            ? <div style="color:#6a6a74;font-size:13px">no visits yet</div>
            : props.byDay.slice().reverse().map((d) => (
                <div title={`${d.day} · ${d.visits}`} style={`background:var(--accent);border-radius:3px;height:${(d.visits / maxDaily) * 100}%;min-height:2px;opacity:0.85`} />
              ))}
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem;margin:2rem 0">
          <div>
            <h3 style="font-family:var(--serif);font-size:1.2rem;font-weight:400;margin:0 0 .5rem">top paths</h3>
            <table>
              <thead><tr><th>path</th><th style="text-align:right">hits</th></tr></thead>
              <tbody>
                {props.paths.length === 0
                  ? <tr><td colspan={2} style="color:#6a6a74">—</td></tr>
                  : props.paths.map((p) => <tr><td class="mono">{p.path}</td><td style="text-align:right">{fmt(p.hits)}</td></tr>)}
              </tbody>
            </table>
          </div>
          <div>
            <h3 style="font-family:var(--serif);font-size:1.2rem;font-weight:400;margin:0 0 .5rem">top countries</h3>
            <table>
              <thead><tr><th>country</th><th style="text-align:right">hits</th></tr></thead>
              <tbody>
                {props.countries.length === 0
                  ? <tr><td colspan={2} style="color:#6a6a74">—</td></tr>
                  : props.countries.map((c) => <tr><td class="mono">{c.country ?? '—'}</td><td style="text-align:right">{fmt(c.hits)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>

        <h3 style="font-family:var(--serif);font-size:1.2rem;font-weight:400;margin:0 0 .5rem">
          recent chats <a href="/admin/chats" style="font-size:12px;font-family:var(--mono);margin-left:.5rem">all ↗</a>
        </h3>
        <table>
          <thead>
            <tr><th>started</th><th>preview</th><th>country</th><th style="text-align:right">msgs</th><th style="text-align:right">tokens</th></tr>
          </thead>
          <tbody>
            {props.recentChats.length === 0
              ? <tr><td colspan={5} style="color:#6a6a74">no chats yet</td></tr>
              : props.recentChats.map((c) => (
                  <tr>
                    <td class="mono">{c.started_at}</td>
                    <td><a href={`/admin/chats/${c.id}`}>{c.first_message?.slice(0, 60) ?? '—'}</a></td>
                    <td class="mono">{c.country ?? '—'}</td>
                    <td style="text-align:right">{c.msg_count}</td>
                    <td style="text-align:right" class="mono">{fmt((c.input_tokens ?? 0) + (c.output_tokens ?? 0))}</td>
                  </tr>
                ))}
          </tbody>
        </table>
      </AdminShell>
    )
  }
}

function Stat() {
  return (props: { k: string; v: string; sub?: string }) => (
    <div class="stat">
      <div class="k">{props.k}</div>
      <div class="v">{props.v}</div>
      {props.sub && <div class="sub">{props.sub}</div>}
    </div>
  )
}

function LoginPage() {
  return ({ error }: { error?: string } = {}) => (
    <Document title="admin login — noahOS">
      <div class="admin">
        <div class="login-box">
          <h1>admin · noahOS</h1>
          <form method="post" action="/admin/login">
            <label for="password">password</label>
            <input id="password" name="password" type="password" autocomplete="current-password" autofocus />
            <button type="submit">sign in</button>
            {error && <div class="err">{error}</div>}
          </form>
          <p style="margin-top:1.5rem;font-size:12px;color:#6a6a74;font-family:var(--mono)">
            set via: wrangler secret put ADMIN_PASSWORD
          </p>
        </div>
      </div>
    </Document>
  )
}

function VisitsPage() {
  return ({ visits }: { visits: Awaited<ReturnType<typeof getRecentVisits>> }) => (
    <AdminShell active="visits">
      <h2 style="font-family:var(--serif);font-weight:400;font-size:1.5rem;margin:0 0 1rem">
        recent visits <span style="font-size:12px;color:#6a6a74;font-family:var(--mono);margin-left:.5rem">({visits.length})</span>
      </h2>
      <table>
        <thead>
          <tr><th>when</th><th>path</th><th>country</th><th>city</th><th>user-agent</th><th>referrer</th></tr>
        </thead>
        <tbody>
          {visits.length === 0
            ? <tr><td colspan={6} style="color:#6a6a74">no visits yet.</td></tr>
            : visits.map((v) => (
                <tr>
                  <td class="mono" style="white-space:nowrap">{v.ts}</td>
                  <td class="mono">{v.path}</td>
                  <td class="mono">{v.country ?? '—'}</td>
                  <td class="mono">{v.city ?? '—'}</td>
                  <td style="max-width:260px;font-family:var(--mono);font-size:11.5px;color:#6a6a74;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
                    {v.is_bot ? 'bot · ' : ''}{v.user_agent?.slice(0, 60) ?? '—'}
                  </td>
                  <td class="mono" style="max-width:220px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{v.referrer ?? '—'}</td>
                </tr>
              ))}
        </tbody>
      </table>
    </AdminShell>
  )
}

function ChatsListPage() {
  return ({ chats }: { chats: Awaited<ReturnType<typeof getRecentChats>> }) => (
    <AdminShell active="chats">
      <h2 style="font-family:var(--serif);font-weight:400;font-size:1.5rem;margin:0 0 1rem">
        all chats <span style="font-size:12px;color:#6a6a74;font-family:var(--mono);margin-left:.5rem">({chats.length})</span>
      </h2>
      <table>
        <thead><tr><th>started</th><th>last</th><th>preview</th><th>country</th><th style="text-align:right">msgs</th><th style="text-align:right">tokens</th></tr></thead>
        <tbody>
          {chats.length === 0
            ? <tr><td colspan={6} style="color:#6a6a74">no chats yet</td></tr>
            : chats.map((c) => (
                <tr>
                  <td class="mono">{c.started_at}</td>
                  <td class="mono">{c.last_at}</td>
                  <td><a href={`/admin/chats/${c.id}`}>{c.first_message?.slice(0, 70) ?? '—'}</a></td>
                  <td class="mono">{c.country ?? '—'}</td>
                  <td style="text-align:right">{c.msg_count}</td>
                  <td style="text-align:right" class="mono">{((c.input_tokens ?? 0) + (c.output_tokens ?? 0)).toLocaleString()}</td>
                </tr>
              ))}
        </tbody>
      </table>
    </AdminShell>
  )
}

function ChatDetailPage() {
  return ({ sessionId, messages }: { sessionId: string; messages: Awaited<ReturnType<typeof getChatMessages>> }) => {
    const totalIn = messages.reduce((a, m) => a + (m.input_tokens ?? 0), 0)
    const totalOut = messages.reduce((a, m) => a + (m.output_tokens ?? 0), 0)
    return (
      <AdminShell active="chats">
        <div style="margin-bottom:1rem;font-family:var(--mono);font-size:12px;color:#6a6a74">
          <a href="/admin/chats">← all chats</a> · session <b style="color:#1a1a1f">{sessionId}</b>
        </div>
        <div style="margin-bottom:1rem;font-family:var(--mono);font-size:12px;color:#6a6a74">
          {messages.length} messages · {totalIn.toLocaleString()} in / {totalOut.toLocaleString()} out tokens
        </div>
        <div class="chat-view">
          {messages.length === 0
            ? <div style="color:#6a6a74">empty</div>
            : messages.map((m) => (
                <div class={`msg ${m.role}`}>
                  <div class="role">{m.role} · {m.ts}</div>
                  <div class="content">{m.content || '(empty)'}</div>
                  {(m.input_tokens != null || m.output_tokens != null || m.latency_ms != null || m.error) && (
                    <div style="font-family:var(--mono);font-size:11px;color:#6a6a74;margin-top:.5rem">
                      {m.model && `model ${m.model}`}
                      {m.input_tokens != null ? ` · in ${m.input_tokens}` : ''}
                      {m.output_tokens != null ? ` · out ${m.output_tokens}` : ''}
                      {m.latency_ms != null ? ` · ${m.latency_ms}ms` : ''}
                      {m.stop_reason ? ` · stop: ${m.stop_reason}` : ''}
                      {m.error ? ` · err: ${m.error}` : ''}
                    </div>
                  )}
                </div>
              ))}
        </div>
      </AdminShell>
    )
  }
}

function BrowsesPage() {
  return ({ browses }: { browses: Awaited<ReturnType<typeof getRecentBrowses>> }) => (
    <AdminShell active="browses">
      <h2 style="font-family:var(--serif);font-weight:400;font-size:1.5rem;margin:0 0 1rem">
        recent browses <span style="font-size:12px;color:#6a6a74;font-family:var(--mono);margin-left:.5rem">({browses.length})</span>
      </h2>
      <table>
        <thead>
          <tr><th>when</th><th>verdict</th><th>url</th><th>title</th><th>reason</th><th style="text-align:right">status</th></tr>
        </thead>
        <tbody>
          {browses.length === 0
            ? <tr><td colspan={6} style="color:#6a6a74">no browses yet.</td></tr>
            : browses.map((b) => (
                <tr>
                  <td class="mono" style="white-space:nowrap">{b.ts}</td>
                  <td class="mono">
                    <span class={`verdict-pill v-${b.verdict}`}>{b.verdict}</span>
                  </td>
                  <td class="mono" style="max-width:320px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
                    <a href={b.url} target="_blank" rel="noreferrer">{b.url}</a>
                  </td>
                  <td style="max-width:220px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{b.title ?? '—'}</td>
                  <td style="max-width:280px;color:#6a6a74;font-size:12.5px">{b.reason ?? '—'}</td>
                  <td class="mono" style="text-align:right">{b.status ?? (b.error ? 'err' : '—')}</td>
                </tr>
              ))}
        </tbody>
      </table>
    </AdminShell>
  )
}

function fmt(n: number | null | undefined): string {
  if (n == null) return '0'
  return n.toLocaleString('en-US')
}
