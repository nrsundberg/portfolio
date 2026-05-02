/**
 * Hydrated noahOS desktop — one big client island that owns all OS state:
 * window positions, focus, drag, menu dropdowns, dock, zoom, about panel,
 * streaming chat, and terminal-emulator mode.
 *
 * Windows:
 *  - resume / projects / photos  — singletons (reopen focuses existing)
 *  - chat                         — multi-instance, each with its own messages
 *                                   and a mode flag ('chat' | 'terminal').
 *  - browser                      — multi-instance, each with its own urlStack.
 *
 * Follows remix/component conventions:
 *  - function C(handle, setup) { setup runs once; return (props) => render fn }
 *  - state is plain variables in setup scope; call handle.update() to rerender
 *  - events via `mix={[on('click', ...)]}`
 *  - global listeners via `addEventListeners(target, handle.signal, {...})`
 */
import {
  addEventListeners,
  clientEntry,
  on,
  ref,
  type Handle,
} from 'remix/component'

// ---------- window kinds ----------

type WinKind = 'chat' | 'resume' | 'projects' | 'photos' | 'browser'
type MenuKey = 'apple' | 'file' | 'edit' | 'view' | 'window' | 'help'
type ZoomLevel = 'normal' | 'in' | 'out'

interface Msg {
  role: 'user' | 'assistant'
  content: string
}

interface TermLine {
  kind: 'prompt' | 'stdout' | 'error'
  // For prompt lines: the cwd the command was run from + the command text.
  cwd?: string
  text: string
}

interface BrowseCard {
  verdict: 'safe' | 'suspicious' | 'blocked'
  reason: string
  url: string
  title?: string | null
  description?: string | null
  image?: string | null
  status?: number | null
  error?: string | null
}

interface BaseWin {
  id: string
  kind: WinKind
  title: string
  visible: boolean
  minimized: boolean
  x: number
  y: number
  w: number
  h: number
  z: number
  prev?: { x: number; y: number; w: number; h: number }
}

interface ChatInstance extends BaseWin {
  kind: 'chat'
  mode: 'chat' | 'terminal'
  messages: Msg[]
  streaming: boolean
  chatError: string | null
  inputFocusToken: number
  termCwd: string
  termLines: TermLine[]
}

interface BrowserInstance extends BaseWin {
  kind: 'browser'
  currentUrl: string | null
  currentCard: BrowseCard | null
  iframeState: 'idle' | 'loading' | 'loaded' | 'blocked' | 'warning'
  iframeNonce: number
  urlStack: string[]
  stackIndex: number
  browsing: boolean
  browseError: string | null
  iframeTimeoutId: ReturnType<typeof setTimeout> | null
  urlInputNode: HTMLInputElement | null
}

interface SimpleWin extends BaseWin {
  kind: 'resume' | 'projects' | 'photos'
}

type Win = ChatInstance | BrowserInstance | SimpleWin

// ---------- project metadata ----------

const PROJECTS = [
  { slug: 'tabledeck',      name: 'Tabledeck',          desc: 'Real-time interactive card games — play online or use as a deployed scoreboard.', url: 'https://tabledeck.us' },
  { slug: 'pickup-roster',  name: 'Pickup Roster',      desc: 'Helps schools run the end-of-day car line better, more securely, and safer.',     url: 'https://pickuproster.com' },
  { slug: 'church-finder',  name: 'Based Church Finder', desc: 'Aggregates SBC / 9Marks / Founders Ministry data to help find like-minded churches.', url: 'https://basedchurchfinder.com' },
  { slug: 'elle',           name: 'Elle · portfolio',   desc: "Portfolio site for Elle, Noah's wife.",                                             url: 'https://elle.sundbergsco.com' },
  { slug: 'cliper',         name: 'Cliper',             desc: 'A connection platform for music artists to pay for UGC.',                          url: 'https://cliper.app' },
  { slug: 'sam-barber',     name: 'Sam Barber Files',   desc: 'Hyper-niche site for country artist Sam Barber to release unreleased content to fans.', url: 'https://sambarberfiles.com' },
]

// ---------- fake filesystem (terminal mode) ----------
// All content pulled from app/utils/prompt.ts::REFERENCE and the resume PDF.
// Facts not in those sources are omitted by design.

type FsEntry =
  | { kind: 'file'; content: string }
  | { kind: 'dir'; children: Record<string, FsEntry> }

function file(content: string): FsEntry { return { kind: 'file', content: content.trim() + '\n' } }
function dir(children: Record<string, FsEntry>): FsEntry { return { kind: 'dir', children } }

const FILESYSTEM: FsEntry = dir({
  'README.md': file(`
welcome to noahOS terminal mode.

this is a small read-only filesystem populated from noah's real bio.
poke around with:

  ls              list entries in the current directory
  cd <dir>        change directory (supports .., ~, absolute paths)
  cat <file>      print a file
  tree            print the whole tree
  open <project>  open a project in a new tab (tabledeck, cliper, ...)
  help            list every command
  chat            return to chat mode

contact: noahsundberg@gmail.com
  `),

  'about.md': file(`
about noah

full-stack software engineer based in baltimore, maryland. lives with his wife elle,
their 1-year-old son, and their dog dobby.

open to contract work and side projects — "would love to do anything as a side
project, really enjoys a problem, reach out." not looking for full-time roles
right now. best contact: noahsundberg@gmail.com.

faith: reformed baptist. currently pursuing an m.div at southern baptist
theological seminary (sbts).

hobbies: family walks, skiing in colorado, time on the water.

origin story: got into software writing excel macros as a junior accountant and
realized how cool software can be.

geography: grew up in minnesota, met elle in high school there. did grad school
at nc state in raleigh. now lives in baltimore.
  `),

  'resume.md': file(`
noah sundberg — resume

baltimore, maryland
(218) 513-9917 · noahsundberg@gmail.com
github: nrsundberg

work experience

senior software engineer (technical director)
visionist inc. · columbia, md · september 2025 – present
  led two teams totaling ~20 people. coordinated requirements, schedules, and
  deliverables with dev and customer stakeholders. focused on technical
  efficiency and scalability. spearheaded deployment to cloud and disconnected
  targets.

staff software engineer / data scientist (team lead)
visionist inc. · june 2024 – september 2025
  built a full-stack remix application with a kafka messaging pipeline and a
  springboot + kotlin rest api for statistical analysis. built a streaming
  analytic pipeline that compresses millions of data points into rollups every
  few minutes. forked apache flink for custom functionality — improved
  processing efficiency by 65%. built dev/pre-prod/prod tooling with docker
  compose, gradle, and nginx. shrunk repo size by publishing semi-static
  modules as gradle deps in local gitlab.

software engineer / data scientist
visionist inc. · may 2023 – june 2024
  rewrote a critical portion of the app: cut total loc by ~30%, lowered
  complexity for feature work, and brought initial page hydration from 2s
  to under 0.5s. transitioned an internal cli tool into a managed service.
  built a realistic test data generator, later adopted as a customer feature.

consultant (scrum master, master's program)
elevate credit · raleigh, nc · may 2022 – may 2023
  built a predictive default-risk model using logistic regression. analyzed
  large datasets (2500+ columns, 5m+ rows) from elevate and credit bureaus
  with python and r. identified post-covid shifts in customer financial
  attributes via model analysis and significance testing.

junior accountant
growthzone ams · nisswa, mn · january 2021 – may 2022
  formulated recurring-revenue models for financial-statement reconciliation.
  built asc 606-compliant financial models in excel/vba.

education

m.div, southern baptist theological seminary (in progress)
m.s. analytics, nc state university — 2022–2023
b.b.a. finance & accounting, stetson university, deland fl — 2019–2022
  `),

  'contact.md': file(`
contact noah

email: noahsundberg@gmail.com
phone: (218) 513-9917
based: baltimore, maryland
github: nrsundberg

best way to reach him is email. he's open to contract work and side projects;
not looking for full-time roles right now.
  `),

  'stack.md': file(`
technical stack

languages
  typescript · kotlin · java · python · r

technologies
  docker · git · rsocket · apache flink · kafka · rabbitmq
  postgres · mongodb · lancedb · gradle · aws

other
  tailwindcss · ssr react (remix) · springboot · prisma
  nginx · fly.io · supabase · minio · cloudflare workers + d1

specialties noah calls out
  springboot · flink · kafka · kotlin · java · data science
  real-time analytics. also the core noah-dev stack: remix 3 on
  cloudflare workers.
  `),

  projects: dir({
    'tabledeck.md': file(`
tabledeck — https://tabledeck.us

a collection of real-time interactive card games. play with friends online, or
use it as a deployed scoreboard while playing in person.

open with: open tabledeck
    `),
    'pickup-roster.md': file(`
pickup roster — https://pickuproster.com

helps schools manage their end-of-day car pickup line — better, more secure,
and safer.

related (from resume): tome school car pickup bingo — a 30-hour remix + fly.io
+ supabase build for a local private school that displays recent pickups and
runs a bingo game for students waiting their turn.

open with: open pickup-roster
    `),
    'church-finder.md': file(`
based church finder — https://basedchurchfinder.com

aggregates church-finder results to help you find a like-minded, more specific
church. currently pulls from sbc, 9marks, and founders ministry.

open with: open church-finder
    `),
    'elle-portfolio.md': file(`
elle portfolio — https://elle.sundbergsco.com

a portfolio site noah built for his wife elle.

open with: open elle
    `),
    'cliper.md': file(`
cliper — https://cliper.app

a connection platform for music artists to pay for ugc (user-generated
content).

open with: open cliper
    `),
    'sam-barber.md': file(`
sam barber files — https://sambarberfiles.com

a hyper-niche site for country artist sam barber to release unreleased videos,
audio, and photos for fans without putting it on social media. assets hosted
on s3 with cloudfront as the cdn — built to handle up to ~1m requests/hour
at peak traffic.

open with: open sam-barber
    `),
  }),

  work: dir({
    'visionist.md': file(`
visionist inc. · columbia, maryland

senior software engineer (technical director) — september 2025 – present
  led two teams comprised of about 20 people total. coordinated requirements,
  schedules, and deliverables with the development team and customer
  stakeholders. focused on executing solutions with the greatest technical
  efficiency and scalability. spearheaded deployment of products to different
  targets, both cloud and disconnected.

staff software engineer / data scientist (team lead) — june 2024 – september 2025
  developed a full-stack remix application, implementing a messaging pipeline
  using kafka and a springboot rest api in kotlin for advanced statistical
  analysis. built a streaming analytic pipeline to compress millions of data
  points into precise rollups every few minutes. forked apache flink for
  needed custom functionality that improved processing efficiency by 65%.
  created build tooling for dev / pre-prod / production environments with
  docker compose, gradle, and nginx. reduced repository size by publishing
  semi-static modules as gradle dependencies in local gitlab.

software engineer / data scientist (individual contributor) — may 2023 – june 2024
  rewrote a critical portion of the application — reduced total loc by ~30%,
  decreased complexity for developers adding features, and quickened initial
  page hydration from 2s to less than half a second. transitioned an
  internally developed cli tool to a managed service. developed a powerful
  tool for generating realistic test data, later adapted as a customer
  feature.

viscon 2024 · selected to present at visionist's inaugural peer-led
conference. delivered two 1-hour talks: "excel-erate: work smarter, not
harder" and "remix full-stack: mastering web blazingly fast." 20+ hours of
prep per talk.

jimbot · pitched and led an internal llm chatbot (rag over visionist hr
content) as part of visionist's shark tank-style ir&d contest. shipped in
just over 7 weeks on aws ec2 with a local llama 3 model. 40%+ of the company
uses it bi-weekly.
    `),
    'elevate-credit.md': file(`
elevate credit · raleigh, north carolina

consultant (scrum master, master's program) — may 2022 – may 2023

  developed a predictive, stable default-risk model for elevate's financial
  services using logistic regression.

  analyzed and prepared large datasets (2500+ columns, 5m+ rows) from
  elevate and credit bureaus with python and r.

  identified shifts in customer financial attributes post-covid-19 through
  model analysis and significance testing.
    `),
    'growthzone.md': file(`
growthzone ams · nisswa, minnesota

junior accountant — january 2021 – may 2022

  formulated recurring revenue models for financial statement reconciliation.

  designed and executed financial models to become asc 606 compliant with
  microsoft excel / vba. the cfo would receive a file from the sales manager
  and the workbook would automatically close the monthly capitalized
  commission entry.

noah credits this role as his origin story — writing excel macros here made
him realize how cool software can be.
    `),
  }),

  education: dir({
    'sbts.md': file(`
southern baptist theological seminary

m.div — in progress.

faith is extremely important to noah. he is a reformed baptist.
    `),
    'nc-state.md': file(`
nc state university · raleigh, north carolina

m.s. analytics — 2022 – 2023.
    `),
    'stetson.md': file(`
stetson university · deland, florida

b.b.a. finance & accounting (dual degree) — 2019 – 2022.
    `),
  }),
})

// ---------- fs helpers ----------

function splitPath(p: string): string[] {
  return p.split('/').filter((s) => s.length > 0)
}

function joinAbs(parts: string[]): string {
  return '/' + parts.join('/')
}

/** Normalize a user-supplied path against a cwd into an absolute path. */
function resolvePath(cwd: string, input: string): string {
  const raw = input.trim()
  if (!raw) return cwd
  let base: string[]
  if (raw === '~' || raw.startsWith('~/')) {
    base = []
    const rest = raw === '~' ? '' : raw.slice(2)
    for (const seg of splitPath(rest)) base = step(base, seg)
    return joinAbs(base)
  }
  if (raw.startsWith('/')) {
    base = []
  } else {
    base = splitPath(cwd)
  }
  for (const seg of splitPath(raw)) base = step(base, seg)
  return joinAbs(base)
}

function step(parts: string[], seg: string): string[] {
  if (seg === '.' || seg === '') return parts
  if (seg === '..') { const next = parts.slice(); next.pop(); return next }
  return [...parts, seg]
}

function lookup(absPath: string): FsEntry | null {
  const parts = splitPath(absPath)
  let cur: FsEntry = FILESYSTEM
  for (const seg of parts) {
    if (cur.kind !== 'dir') return null
    const next = cur.children[seg]
    if (!next) return null
    cur = next
  }
  return cur
}

function sortedEntries(d: { children: Record<string, FsEntry> }): Array<[string, FsEntry]> {
  return Object.entries(d.children).sort(([a, ae], [b, be]) => {
    // directories first, then files, then alpha
    const ad = ae.kind === 'dir' ? 0 : 1
    const bd = be.kind === 'dir' ? 0 : 1
    if (ad !== bd) return ad - bd
    return a.localeCompare(b)
  })
}

function formatTree(path: string, entry: FsEntry, indent: string, isLast: boolean, lines: string[]) {
  const connector = indent === '' ? '' : (isLast ? '└── ' : '├── ')
  const name =
    path === '' ? '/' :
    path.split('/').pop()! + (entry.kind === 'dir' ? '/' : '')
  lines.push(indent + connector + name)
  if (entry.kind === 'dir') {
    const children = sortedEntries(entry)
    const childIndent = indent + (indent === '' ? '' : (isLast ? '    ' : '│   '))
    children.forEach(([n, e], i) => {
      const childPath = (path === '' ? '' : path) + '/' + n
      formatTree(childPath, e, childIndent, i === children.length - 1, lines)
    })
  }
}

// ---------- the desktop ----------

export const Desktop = clientEntry(
  '/assets/desktop.js#Desktop',
  function Desktop(handle: Handle) {
    // ---- viewport / sizing helpers ----
    // Used to clamp window defaults to the actual viewport (so phones don't
    // get 900-px-wide browsers off-screen) and to detect mobile for the
    // auto-fullscreen + no-dock behavior.
    function getViewport() {
      const w = typeof window !== 'undefined' ? window.innerWidth : 1440
      const h = typeof window !== 'undefined' ? window.innerHeight : 900
      return { w, h, isMobile: w < 768 }
    }
    const MENUBAR_PX = 30
    const DOCK_PX = 70 // dock height + bottom gap; only relevant on desktop
    const MARGIN_PX = 8

    function clampWinSize(defaultW: number, defaultH: number) {
      const vp = getViewport()
      const maxW = Math.max(240, vp.w - MARGIN_PX * 2)
      const maxH = Math.max(200, vp.h - MENUBAR_PX - (vp.isMobile ? MARGIN_PX : DOCK_PX) - MARGIN_PX)
      return { w: Math.min(defaultW, maxW), h: Math.min(defaultH, maxH) }
    }

    function maximizedRect() {
      const vp = getViewport()
      if (vp.isMobile) {
        return { x: 0, y: MENUBAR_PX, w: vp.w, h: vp.h - MENUBAR_PX }
      }
      return {
        x: MARGIN_PX,
        y: MENUBAR_PX + MARGIN_PX,
        w: Math.max(280, vp.w - MARGIN_PX * 2),
        h: Math.max(220, vp.h - MENUBAR_PX - DOCK_PX - MARGIN_PX),
      }
    }

    function clampWinPosition(w: BaseWin, x: number, y: number) {
      const vp = getViewport()
      const minVisibleX = Math.min(160, Math.max(80, Math.floor(w.w * 0.35)))
      const minX = Math.min(0, -w.w + minVisibleX)
      const maxX = Math.max(0, vp.w - minVisibleX)
      const maxY = Math.max(MENUBAR_PX + 8, vp.h - 72)
      return {
        x: Math.min(maxX, Math.max(minX, x)),
        y: Math.min(maxY, Math.max(MENUBAR_PX + 2, y)),
      }
    }

    // The "windowed" rect that the green-+ maximize toggle restores to on
    // mobile. Roughly 92% wide, 70% tall, centered horizontally, parked just
    // under the menubar.
    function mobileWindowedPrev() {
      const vp = getViewport()
      const w = Math.max(280, Math.floor(vp.w * 0.92))
      const h = Math.max(360, Math.floor(vp.h * 0.70))
      const x = Math.max(MARGIN_PX, Math.floor((vp.w - w) / 2))
      const y = MENUBAR_PX + 16
      return { x, y, w, h }
    }

    // ---- window list (multi-instance) ----
    let topZ = 10
    let wins: Win[] = [
      makeChat('chat-1', 340, 68),
      // singletons seeded hidden; they appear when opened.
      makeSimple('resume', 'Resume — resume.md', 48, 82, 420, 520, 9),
      makeSimple('projects', 'Projects — 6 items', 680, 110, 460, 500, 8),
      makeSimple('photos', 'Photos', 140, 180, 360, 440, 7),
    ]
    let chatCounter = 1
    let browserCounter = 0
    // last-spawn coordinates per kind, for cascading offsets.
    const lastSpawn: Record<'chat' | 'browser', { x: number; y: number }> = {
      chat: { x: 340, y: 68 },
      browser: { x: 200, y: 90 },
    }

    // Re-center once we know the viewport width (client only). Chat/browser
    // windows stay windowed even on narrow viewports; maximize is explicit via
    // the green button or titlebar double-click.
    handle.queueTask(() => {
      const vp = getViewport()
      const c1 = wins.find((w) => w.id === 'chat-1')
      if (c1) {
        const sized = clampWinSize(600, 470)
        c1.w = sized.w
        c1.h = sized.h
        c1.prev = undefined
        const centered = clampWinPosition(
          c1,
          Math.max(MARGIN_PX, Math.floor(vp.w / 2 - c1.w / 2)),
          c1.y,
        )
        c1.x = centered.x
        c1.y = centered.y
        lastSpawn.chat.x = c1.x; lastSpawn.chat.y = c1.y
      }
      const p = wins.find((w) => w.id === 'projects')
      if (p && !vp.isMobile) p.x = Math.max(60, vp.w - p.w - 72)
      handle.update()
    })

    let dockVisible = true
    let iconsVisible = true
    let zoom: ZoomLevel = 'normal'
    let aboutOpen = false
    let openMenu: MenuKey | null = null
    let clockNow = new Date()

    // ---- factories ----
    function makeChat(id: string, x: number, y: number): ChatInstance {
      topZ++
      const sized = clampWinSize(600, 470)
      const base = { id, kind: 'chat' as const, title: titleFor('chat', id),
        visible: true, minimized: false,
        mode: 'chat' as const,
        messages: [] as Msg[],
        streaming: false,
        chatError: null as string | null,
        inputFocusToken: 0,
        termCwd: '/',
        termLines: [] as TermLine[],
        z: topZ,
      }
      const rect = { x, y, w: sized.w, h: sized.h }
      const pos = clampWinPosition({ ...base, ...rect }, x, y)
      return { ...base, ...rect, ...pos }
    }

    function makeBrowser(id: string, x: number, y: number): BrowserInstance {
      topZ++
      const sized = clampWinSize(900, 620)
      const base = { id, kind: 'browser' as const, title: titleFor('browser', id),
        visible: true, minimized: false,
        currentUrl: null,
        currentCard: null,
        iframeState: 'idle' as const,
        iframeNonce: 0,
        urlStack: [] as string[],
        stackIndex: -1,
        browsing: false,
        browseError: null as string | null,
        iframeTimeoutId: null as ReturnType<typeof setTimeout> | null,
        urlInputNode: null as HTMLInputElement | null,
        z: topZ,
      }
      const rect = { x, y, w: sized.w, h: sized.h }
      const pos = clampWinPosition({ ...base, ...rect }, x, y)
      return { ...base, ...rect, ...pos }
    }

    function makeSimple(id: string, title: string, x: number, y: number, w: number, h: number, z: number): SimpleWin {
      const vp = getViewport()
      const sized = clampWinSize(w, h)
      if (vp.isMobile) {
        return {
          id, kind: id as 'resume' | 'projects' | 'photos', title,
          visible: false, minimized: false,
          x: 0, y: MENUBAR_PX, w: vp.w, h: vp.h - MENUBAR_PX, z,
          prev: mobileWindowedPrev(),
        }
      }
      return {
        id, kind: id as 'resume' | 'projects' | 'photos', title,
        visible: false, minimized: false,
        x, y, w: sized.w, h: sized.h, z,
      }
    }

    function titleFor(kind: 'chat' | 'browser', id: string): string {
      const n = id.split('-')[1] ?? '1'
      if (kind === 'chat') return `chat ${n} — noah@noahOS: ~/chat`
      return `Browser ${n}`
    }

    // ---- helpers ----
    function byId(id: string): Win | undefined {
      return wins.find((w) => w.id === id)
    }
    function chatsOf(): ChatInstance[] {
      return wins.filter((w): w is ChatInstance => w.kind === 'chat')
    }
    function browsersOf(): BrowserInstance[] {
      return wins.filter((w): w is BrowserInstance => w.kind === 'browser')
    }
    function topWindow(): Win | null {
      let best: Win | null = null
      for (const w of wins) {
        if (!w.visible || w.minimized) continue
        if (!best || w.z > best.z) best = w
      }
      return best
    }
    function frontMostOf(kind: WinKind): Win | null {
      let best: Win | null = null
      for (const w of wins) {
        if (w.kind !== kind) continue
        if (!w.visible || w.minimized) continue
        if (!best || w.z > best.z) best = w
      }
      return best
    }
    function mostRecentMinimizedOf(kind: WinKind): Win | null {
      let best: Win | null = null
      for (const w of wins) {
        if (w.kind !== kind) continue
        if (!w.visible) continue
        if (!w.minimized) continue
        if (!best || w.z > best.z) best = w
      }
      return best
    }

    function cascadePoint(kind: 'chat' | 'browser'): { x: number; y: number } {
      const last = lastSpawn[kind]
      const { w: vw, h: vh } = getViewport()
      let nx = last.x + 24
      let ny = last.y + 24
      // bounce back to upper-left if the cascade is running off-screen.
      // We don't assume a particular window width here — the new window
      // size is already clamped by clampWinSize().
      if (nx > vw - 60) nx = 16
      if (ny > vh - 100) ny = 60
      lastSpawn[kind] = { x: nx, y: ny }
      return { x: nx, y: ny }
    }

    // Per-kind instance caps — keeps abuse + browser-memory in check.
    const MAX_CHATS = 8
    const MAX_BROWSERS = 8
    const ICON_CLICK_DELAY_MS = 190
    let pendingAppClick: ReturnType<typeof setTimeout> | null = null

    function clearPendingAppClick() {
      if (pendingAppClick !== null) {
        clearTimeout(pendingAppClick)
        pendingAppClick = null
      }
    }

    function spawnChat(): ChatInstance | null {
      if (chatsOf().length >= MAX_CHATS) {
        // At the cap: focus the front-most instead of refusing silently.
        const front = frontMostOf('chat')
        if (front) focusWindow(front.id)
        return null
      }
      chatCounter++
      const { x, y } = cascadePoint('chat')
      const inst = makeChat(`chat-${chatCounter}`, x, y)
      wins.push(inst)
      handle.update()
      return inst
    }

    function spawnBrowser(): BrowserInstance | null {
      if (browsersOf().length >= MAX_BROWSERS) {
        const front = frontMostOf('browser')
        if (front) focusWindow(front.id)
        return null
      }
      browserCounter++
      const { x, y } = cascadePoint('browser')
      const inst = makeBrowser(`browser-${browserCounter}`, x, y)
      wins.push(inst)
      handle.update()
      return inst
    }

    // Icon / dock click: focus existing, un-minimize, or spawn.
    function appClick(kind: WinKind) {
      if (kind === 'chat' || kind === 'browser') {
        const front = frontMostOf(kind)
        if (front) { focusWindow(front.id); return }
        const mini = mostRecentMinimizedOf(kind)
        if (mini) { unMinimize(mini.id); return }
        if (kind === 'chat') spawnChat()
        else spawnBrowser()
        return
      }
      // singleton
      openSingleton(kind)
    }

    // Click handler factory for the chat/browser desktop-icon + dock-icon.
    // - single click (detail=1): focus the front-most existing window, or spawn
    //   if none exists, after a short delay so a double-click can cancel it.
    // - second click in a double-click (detail=2): always spawn a new instance,
    //   matching the OS behavior of "open another window".
    function multiAppClick(kind: 'chat' | 'browser') {
      return (ev: MouseEvent) => {
        clearPendingAppClick()
        if (ev.detail >= 2) {
          if (kind === 'chat') spawnChat()
          else spawnBrowser()
        } else {
          pendingAppClick = setTimeout(() => {
            pendingAppClick = null
            appClick(kind)
          }, ICON_CLICK_DELAY_MS)
        }
      }
    }

    function openSingleton(id: 'resume' | 'projects' | 'photos') {
      const w = byId(id)
      if (!w) return
      topZ++
      w.visible = true
      w.minimized = false
      w.z = topZ
      // On mobile, re-pin to fullscreen each open. The window may have been
      // seeded before the viewport was known (SSR), or the orientation may
      // have changed since last open.
      const vp = getViewport()
      if (vp.isMobile) {
        w.x = 0; w.y = MENUBAR_PX
        w.w = vp.w; w.h = vp.h - MENUBAR_PX
        if (!w.prev) w.prev = mobileWindowedPrev()
      }
      handle.update()
    }

    function closeWindow(id: string) {
      const w = byId(id)
      if (!w) return
      if (w.kind === 'chat' || w.kind === 'browser') {
        // multi-instance: hard-remove, aborting any pending timers.
        if (w.kind === 'browser' && w.iframeTimeoutId !== null) {
          clearTimeout(w.iframeTimeoutId)
        }
        wins = wins.filter((x) => x.id !== id)
      } else {
        // singleton: hide + reset whatever is transient. resume/projects/photos
        // currently have no transient state, so just hide.
        w.visible = false
        w.minimized = false
      }
      handle.update()
    }

    function closeAll() {
      for (const w of [...wins]) {
        if (w.kind === 'chat' || w.kind === 'browser') {
          if (w.kind === 'browser' && w.iframeTimeoutId !== null) {
            clearTimeout(w.iframeTimeoutId)
          }
        }
      }
      wins = wins.filter((w) => w.kind === 'resume' || w.kind === 'projects' || w.kind === 'photos')
        .map((w) => ({ ...w, visible: false, minimized: false }))
      handle.update()
    }

    function miniWindow(id: string) {
      const w = byId(id)
      if (!w) return
      w.minimized = true
      handle.update()
    }

    function focusWindow(id: string) {
      const w = byId(id)
      if (!w) return
      if (w.visible && !w.minimized && topWindow()?.id === id) return
      topZ++
      w.visible = true
      w.minimized = false
      if (w.kind === 'chat') w.inputFocusToken++
      w.z = topZ
      handle.update()
    }

    function unMinimize(id: string) { focusWindow(id) }

    function maximizeToggle(id: string) {
      const w = byId(id)
      if (!w) return
      topZ++
      if (w.prev) {
        w.x = w.prev.x; w.y = w.prev.y; w.w = w.prev.w; w.h = w.prev.h
        w.prev = undefined
      } else {
        w.prev = { x: w.x, y: w.y, w: w.w, h: w.h }
        const next = maximizedRect()
        w.x = next.x
        w.y = next.y
        w.w = next.w
        w.h = next.h
      }
      w.z = topZ
      handle.update()
    }

    function dragWindow(id: string, x: number, y: number) {
      const w = byId(id)
      if (!w) return
      const next = clampWinPosition(w, x, y)
      w.x = next.x
      w.y = next.y
      handle.update()
    }

    // Resize: mutate x/y/w/h for the given window, respecting sane minimums.
    // Called from the eight edge/corner handles in <Win>. If any side is being
    // dragged "inward" past the minimum, the opposite side stays put.
    function resizeWindow(id: string, next: { x?: number; y?: number; w?: number; h?: number }) {
      const w = byId(id)
      if (!w) return
      const MIN_W = 280
      const MIN_H = 180
      if (next.w !== undefined) w.w = Math.max(MIN_W, next.w)
      if (next.h !== undefined) w.h = Math.max(MIN_H, next.h)
      if (next.x !== undefined || next.y !== undefined) {
        const clamped = clampWinPosition(w, next.x ?? w.x, next.y ?? w.y)
        if (next.x !== undefined) w.x = clamped.x
        if (next.y !== undefined) w.y = clamped.y
      }
      // If a "prev" snapshot exists from a previous maximize, clear it so the
      // green-dot toggle doesn't snap the window back to a stale size.
      w.prev = undefined
      handle.update()
    }

    // ---- global listeners ----
    handle.queueTask(() => {
      const clockInterval = setInterval(() => {
        clockNow = new Date()
        handle.update()
      }, 30_000)
      handle.signal.addEventListener('abort', () => clearInterval(clockInterval))
      handle.signal.addEventListener('abort', () => clearPendingAppClick())

      addEventListeners(window, handle.signal, {
        click(e: Event) {
          const t = e.target as HTMLElement
          let changed = false
          if (!t.closest('.menu') && openMenu !== null) { openMenu = null; changed = true }
          if (!t.closest('.about-panel') && !t.closest('.menu') && aboutOpen) { aboutOpen = false; changed = true }
          if (changed) handle.update()
        },
        keydown(e) {
          const ke = e as KeyboardEvent
          if (!(ke.metaKey || ke.ctrlKey)) return
          const k = ke.key.toLowerCase()
          const top = topWindow()
          if (k === 'n') { ke.preventDefault(); spawnChat() }
          else if (k === 't') { ke.preventDefault(); spawnBrowser() }
          else if (k === 'w' && ke.altKey) { ke.preventDefault(); closeAll() }
          else if (k === 'w') { ke.preventDefault(); if (top) closeWindow(top.id) }
          else if (k === 'm') { ke.preventDefault(); if (top) miniWindow(top.id) }
          else if (k === 'f' || k === '1') { ke.preventDefault(); appClick('chat') }
          else if (k === '=' || k === '+') { ke.preventDefault(); zoom = zoom === 'in' ? 'normal' : 'in'; handle.update() }
          else if (k === '-') { ke.preventDefault(); zoom = zoom === 'out' ? 'normal' : 'out'; handle.update() }
          else if (k === '0') { ke.preventDefault(); zoom = 'normal'; handle.update() }
        },
      })
    })

    handle.queueTask(() => {
      document.body.classList.remove('z-in', 'z-out')
      if (zoom === 'in') document.body.classList.add('z-in')
      if (zoom === 'out') document.body.classList.add('z-out')
    })

    // ---- chat streaming (SSE) — scoped to an instance ----
    async function sendMessage(inst: ChatInstance, text: string) {
      const v = text.trim()
      if (!v || inst.streaming) return
      inst.chatError = null
      inst.messages.push({ role: 'user', content: v })
      inst.messages.push({ role: 'assistant', content: '' })
      inst.streaming = true
      handle.update()

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            messages: inst.messages.slice(0, -1),
            clientSessionId: inst.id,
          }),
          signal: handle.signal,
        })
        if (!res.ok) {
          const t = await res.text()
          throw new Error(t || `${res.status}`)
        }
        const reader = res.body!.getReader()
        const decoder = new TextDecoder()
        let buffer = ''

        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const events = buffer.split('\n\n')
          buffer = events.pop() ?? ''
          for (const ev of events) {
            const dataLine = ev.split('\n').find((l) => l.startsWith('data: '))
            const eventLine = ev.split('\n').find((l) => l.startsWith('event: '))
            if (!dataLine) continue
            try {
              const payload = JSON.parse(dataLine.slice(6))
              if (eventLine?.includes('token') && payload.text) {
                const last = inst.messages[inst.messages.length - 1]
                if (last?.role === 'assistant') {
                  last.content += payload.text
                  handle.update()
                }
              } else if (eventLine?.includes('error')) {
                inst.chatError = payload.msg ?? 'stream error'
                handle.update()
              }
            } catch {
              // ignore malformed event
            }
          }
        }
      } catch (err) {
        inst.chatError = err instanceof Error ? err.message : String(err)
        const last = inst.messages[inst.messages.length - 1]
        if (last?.role === 'assistant' && last.content === '') inst.messages.pop()
        handle.update()
      } finally {
        inst.streaming = false
        handle.update()
      }
    }

    // ---- terminal-mode handlers ----
    function enterTerminal(inst: ChatInstance) {
      inst.mode = 'terminal'
      if (inst.termLines.length === 0) {
        inst.termLines.push(
          { kind: 'stdout', text: 'noahOS v0.1 · terminal' },
          { kind: 'stdout', text: "type `help` for commands, `chat` to return." },
          { kind: 'stdout', text: '' },
        )
      }
      handle.update()
    }

    function exitTerminal(inst: ChatInstance) {
      inst.mode = 'chat'
      handle.update()
    }

    function runTerminal(inst: ChatInstance, raw: string) {
      const cmd = raw.trim()
      // Always echo the prompt line even for empty input, matching real shells.
      inst.termLines.push({ kind: 'prompt', cwd: inst.termCwd, text: cmd })
      if (cmd === '') { handle.update(); return }
      const [head, ...rest] = cmd.split(/\s+/)
      const arg = rest.join(' ')
      const name = head.toLowerCase()

      const print = (text: string) => inst.termLines.push({ kind: 'stdout', text })
      const err = (text: string) => inst.termLines.push({ kind: 'error', text })

      switch (name) {
        case 'help': {
          print('commands:')
          print('  help                list every command')
          print('  ls [path]           list entries in the current (or given) directory')
          print('  cd <path>           change directory (.. / ~ / absolute paths supported)')
          print('  pwd                 print the current working directory')
          print('  cat <file>          print a file')
          print('  tree                print the whole filesystem')
          print('  clear               clear the scrollback')
          print('  whoami              prints `visitor`')
          print('  date                prints the current local date/time')
          print("  open <slug|url>     open a project or url in a new tab")
          print('  chat / exit         return to chat mode')
          break
        }
        case 'ls': {
          const target = arg ? resolvePath(inst.termCwd, arg) : inst.termCwd
          const e = lookup(target)
          if (!e) { err(`ls: ${arg || target}: no such file or directory`); break }
          if (e.kind !== 'dir') { print(target.split('/').pop() ?? target); break }
          const items = sortedEntries(e)
          if (items.length === 0) { /* empty dir */ break }
          print(items.map(([n, en]) => (en.kind === 'dir' ? n + '/' : n)).join('  '))
          break
        }
        case 'cd': {
          if (!arg) { inst.termCwd = '/'; break }
          const target = resolvePath(inst.termCwd, arg)
          const e = lookup(target)
          if (!e) { err(`cd: ${arg}: no such file or directory`); break }
          if (e.kind !== 'dir') { err(`cd: ${arg}: not a directory`); break }
          inst.termCwd = target
          break
        }
        case 'pwd': {
          print(inst.termCwd)
          break
        }
        case 'cat': {
          if (!arg) { err('cat: missing file operand'); break }
          const target = resolvePath(inst.termCwd, arg)
          const e = lookup(target)
          if (!e) { err(`cat: ${arg}: no such file or directory`); break }
          if (e.kind !== 'file') { err(`cat: ${arg}: is a directory`); break }
          print(e.content.replace(/\n$/, ''))
          break
        }
        case 'tree': {
          const lines: string[] = []
          formatTree('', FILESYSTEM, '', true, lines)
          for (const l of lines) print(l)
          break
        }
        case 'clear': {
          inst.termLines = []
          handle.update()
          return
        }
        case 'whoami': {
          print('visitor')
          break
        }
        case 'date': {
          print(new Date().toString())
          break
        }
        case 'open': {
          if (!arg) { err('open: missing slug or url'); break }
          const match = PROJECTS.find((p) => p.slug === arg.toLowerCase())
          const url = match
            ? match.url
            : /^https?:\/\//i.test(arg) ? arg : `https://${arg}`
          print(`opening ${url} …`)
          handle.queueTask(() => { window.open(url, '_blank') })
          break
        }
        case 'chat':
        case 'exit': {
          exitTerminal(inst)
          return
        }
        default: {
          err(`command not found: ${head} — type 'help'`)
        }
      }
      handle.update()
    }

    /** Called from the chat-mode input on submit. Intercepts `exit` to flip to terminal. */
    function handleChatSubmit(inst: ChatInstance, value: string) {
      const v = value.trim()
      inst.inputFocusToken++
      if (v.toLowerCase() === 'exit') {
        enterTerminal(inst)
        return
      }
      void sendMessage(inst, value)
    }

    // ---- browser navigation — scoped to an instance ----
    async function navigateTo(inst: BrowserInstance, raw: string, opts: { pushHistory?: boolean } = {}) {
      let v = raw.trim()
      if (!v || inst.browsing) return
      if (!/^https?:\/\//i.test(v)) v = 'https://' + v

      inst.browseError = null
      inst.browsing = true
      if (inst.iframeTimeoutId !== null) {
        clearTimeout(inst.iframeTimeoutId)
        inst.iframeTimeoutId = null
      }
      handle.update()

      try {
        const res = await fetch('/api/browse', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ url: v }),
          signal: handle.signal,
        })
        const payload: unknown = await res.json().catch(() => ({}))
        const p = (payload ?? {}) as Record<string, unknown>
        if (!res.ok) {
          inst.browseError = typeof p.error === 'string' ? p.error : `http ${res.status}`
          return
        }
        const verdictRaw = typeof p.verdict === 'string' ? p.verdict : 'suspicious'
        const verdict: BrowseCard['verdict'] =
          verdictRaw === 'safe' || verdictRaw === 'suspicious' || verdictRaw === 'blocked'
            ? verdictRaw
            : 'suspicious'

        inst.currentCard = {
          verdict,
          reason: typeof p.reason === 'string' ? p.reason : '',
          url: typeof p.url === 'string' ? p.url : v,
          title: typeof p.title === 'string' ? p.title : null,
          description: typeof p.description === 'string' ? p.description : null,
          image: typeof p.image === 'string' ? p.image : null,
          status: typeof p.status === 'number' ? p.status : null,
          error: typeof p.error === 'string' ? p.error : null,
        }
        inst.currentUrl = inst.currentCard.url
        if (inst.urlInputNode) inst.urlInputNode.value = inst.currentUrl

        if (opts.pushHistory !== false) {
          inst.urlStack.splice(inst.stackIndex + 1)
          inst.urlStack.push(inst.currentUrl)
          inst.stackIndex = inst.urlStack.length - 1
        }

        if (verdict !== 'safe') {
          inst.iframeState = 'warning'
        } else {
          inst.iframeState = 'loading'
          inst.iframeNonce++
          const thisUrl = inst.currentUrl
          const thisNonce = inst.iframeNonce
          inst.iframeTimeoutId = setTimeout(() => {
            if (inst.iframeState === 'loading' && inst.currentUrl === thisUrl && inst.iframeNonce === thisNonce) {
              inst.iframeState = 'blocked'
              handle.update()
            }
          }, 4000)
        }
      } catch (err) {
        inst.browseError = err instanceof Error ? err.message : String(err)
      } finally {
        inst.browsing = false
        handle.update()
      }
    }

    function onIframeLoad(inst: BrowserInstance) {
      if (inst.iframeState === 'loading') {
        inst.iframeState = 'loaded'
        if (inst.iframeTimeoutId !== null) { clearTimeout(inst.iframeTimeoutId); inst.iframeTimeoutId = null }
        handle.update()
      }
    }

    function goBack(inst: BrowserInstance) {
      if (inst.stackIndex <= 0) return
      inst.stackIndex--
      void navigateTo(inst, inst.urlStack[inst.stackIndex], { pushHistory: false })
    }
    function goForward(inst: BrowserInstance) {
      if (inst.stackIndex >= inst.urlStack.length - 1) return
      inst.stackIndex++
      void navigateTo(inst, inst.urlStack[inst.stackIndex], { pushHistory: false })
    }
    function reload(inst: BrowserInstance) {
      if (inst.currentUrl) void navigateTo(inst, inst.currentUrl, { pushHistory: false })
    }
    function openInNewTab(inst: BrowserInstance) {
      if (inst.currentUrl) window.open(inst.currentUrl, '_blank')
    }

    function clockStr() {
      const d = clockNow
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      const mo = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
      return `${days[d.getDay()]} ${d.getDate()} ${mo[d.getMonth()]} · ${d.getHours()}:${String(d.getMinutes()).padStart(2,'0')}`
    }

    function toggleMenu(k: MenuKey) {
      openMenu = openMenu === k ? null : k
      handle.update()
    }

    function menuAction(fn: () => void) {
      return () => { fn(); openMenu = null; handle.update() }
    }

    // ---- render ----
    return () => {
      const resume = wins.find((w) => w.id === 'resume') as SimpleWin | undefined
      const projects = wins.find((w) => w.id === 'projects') as SimpleWin | undefined
      const photos = wins.find((w) => w.id === 'photos') as SimpleWin | undefined
      const chats = chatsOf()
      const browsers = browsersOf()
      const top = topWindow()
      const anyChatRunning = chats.some((c) => c.visible)
      const anyBrowserRunning = browsers.some((b) => b.visible)

      // Window menu: list every open window, numbering chats + browsers.
      type WinMenuEntry = { id: string; label: string; minimized: boolean; isTop: boolean }
      const winMenuEntries: WinMenuEntry[] = []
      const chatsSorted = [...chats].sort((a, b) => a.id.localeCompare(b.id))
      chatsSorted.forEach((c, i) => {
        winMenuEntries.push({
          id: c.id,
          label: `Chat ${i + 1}${c.mode === 'terminal' ? ' (terminal)' : ''}${c.minimized ? ' (minimized)' : ''}`,
          minimized: c.minimized,
          isTop: top?.id === c.id,
        })
      })
      const browsersSorted = [...browsers].sort((a, b) => a.id.localeCompare(b.id))
      browsersSorted.forEach((b, i) => {
        winMenuEntries.push({
          id: b.id,
          label: `Browser ${i + 1}${b.minimized ? ' (minimized)' : ''}`,
          minimized: b.minimized,
          isTop: top?.id === b.id,
        })
      })
      for (const s of [resume, projects, photos]) {
        if (!s || !s.visible) continue
        const name = s.id[0].toUpperCase() + s.id.slice(1)
        winMenuEntries.push({
          id: s.id,
          label: `${name}${s.minimized ? ' (minimized)' : ''}`,
          minimized: s.minimized,
          isTop: top?.id === s.id,
        })
      }

      return (
        <>
          {/* MENU BAR */}
          <div class="menubar">
            <MenuButton k="apple" open={openMenu} onToggle={toggleMenu} label="◉" btnClass="apple">
              <Item label="About noahOS" onClick={menuAction(() => { aboutOpen = true })} />
              <hr />
              <Item label="Focus Chat" kbd="⌘1" onClick={menuAction(() => appClick('chat'))} />
              <Item label="Close All Windows" kbd="⌘⌥W" onClick={menuAction(() => closeAll())} />
            </MenuButton>
            <div class="brand">noahOS</div>
            <MenuButton k="file" open={openMenu} onToggle={toggleMenu} label="File">
              <Item label="New Chat" kbd="⌘N" onClick={menuAction(() => spawnChat())} />
              <Item label="New Browser" kbd="⌘T" onClick={menuAction(() => spawnBrowser())} />
              <hr />
              <Item label="Open Resume" onClick={menuAction(() => openSingleton('resume'))} />
              <Item label="Open Projects" onClick={menuAction(() => openSingleton('projects'))} />
              <Item label="Open Photos" onClick={menuAction(() => openSingleton('photos'))} />
              <hr />
              <Item label="Close Window" kbd="⌘W" onClick={menuAction(() => {
                const t = topWindow(); if (t) closeWindow(t.id)
              })} />
            </MenuButton>
            <MenuButton k="view" open={openMenu} onToggle={toggleMenu} label="View">
              <Item label="Show Dock" check={dockVisible} onClick={menuAction(() => { dockVisible = !dockVisible })} />
              <Item label="Show Desktop Icons" check={iconsVisible} onClick={menuAction(() => { iconsVisible = !iconsVisible })} />
              <hr />
              <Item label="Zoom In" kbd="⌘+" onClick={menuAction(() => { zoom = zoom === 'in' ? 'normal' : 'in' })} />
              <Item label="Zoom Out" kbd="⌘−" onClick={menuAction(() => { zoom = zoom === 'out' ? 'normal' : 'out' })} />
              <Item label="Actual Size" kbd="⌘0" onClick={menuAction(() => { zoom = 'normal' })} />
            </MenuButton>
            <MenuButton k="window" open={openMenu} onToggle={toggleMenu} label="Window">
              <Item label="Minimize" kbd="⌘M" onClick={menuAction(() => {
                const t = topWindow(); if (t) miniWindow(t.id)
              })} />
              <hr />
              {winMenuEntries.length === 0 ? (
                <Item label="(no windows open)" disabled />
              ) : (
                winMenuEntries.map((e) => (
                  <Item
                    key={e.id}
                    label={e.label}
                    kbd={e.minimized ? '○' : '●'}
                    check={e.isTop}
                    onClick={menuAction(() => focusWindow(e.id))}
                  />
                ))
              )}
            </MenuButton>
            <MenuButton k="help" open={openMenu} onToggle={toggleMenu} label="Help">
              <Item label="About this site" onClick={menuAction(() => { aboutOpen = true })} />
              <Item label="View GitHub profile" onClick={menuAction(() => window.open('https://github.com/nrsundberg', '_blank'))} />
              <Item label="Contact Noah" onClick={menuAction(() => { window.location.href = 'mailto:noahsundberg@gmail.com' })} />
            </MenuButton>
            <div class="spacer" />
            <div class="status-icon">◧ 84%</div>
            <div class="status-icon">≋</div>
            <div class="clock">{clockStr()}</div>
          </div>

          {/* DESKTOP ICONS */}
          {iconsVisible && (
            <div class="icons">
              <div class="icon terminal" title="Click to focus · double-click for a new chat" mix={[on<HTMLDivElement, 'click'>('click', multiAppClick('chat'))]}>
                <div class="glyph">❯_</div>
                <div class="label">Chat</div>
              </div>
              <div class="icon resume" mix={[on('click', () => openSingleton('resume'))]}>
                <div class="glyph">📄</div>
                <div class="label">Resume</div>
              </div>
              <div class="icon projects" mix={[on('click', () => openSingleton('projects'))]}>
                <div class="glyph">✦</div>
                <div class="label">Projects</div>
              </div>
              <div class="icon photos" mix={[on('click', () => openSingleton('photos'))]}>
                <div class="glyph">◌</div>
                <div class="label">Photos</div>
              </div>
              <div class="icon browser" title="Click to focus · double-click for a new browser" mix={[on<HTMLDivElement, 'click'>('click', multiAppClick('browser'))]}>
                <div class="glyph"><GlobeIcon /></div>
                <div class="label">Browser</div>
              </div>
            </div>
          )}

          {/* CHAT WINDOWS — one per instance */}
          {chats.map((inst) => (
            <ChatWindow
              key={inst.id}
              inst={inst}
              active={top?.id === inst.id}
              onFocus={() => focusWindow(inst.id)}
              onClose={() => closeWindow(inst.id)}
              onMini={() => miniWindow(inst.id)}
              onMax={() => maximizeToggle(inst.id)}
              onDrag={(x: number, y: number) => dragWindow(inst.id, x, y)}
              onResize={(next) => resizeWindow(inst.id, next)}
              onChatSubmit={(v: string) => handleChatSubmit(inst, v)}
              onTerminalRun={(v: string) => runTerminal(inst, v)}
              onEnterTerminal={() => enterTerminal(inst)}
            />
          ))}

          {/* RESUME WINDOW */}
          {resume && (
            <Win id={resume.id} state={resume}
                 active={top?.id === resume.id}
                 onFocus={() => focusWindow(resume.id)} onClose={() => closeWindow(resume.id)}
                 onMini={() => miniWindow(resume.id)} onMax={() => maximizeToggle(resume.id)}
                 title={resume.title}
                 onDrag={(x: number, y: number) => dragWindow(resume.id, x, y)}
                 onResize={(next) => resizeWindow(resume.id, next)}>
              <h1 class="n">Noah Sundberg</h1>
              <div class="role">full-stack software engineer · baltimore, md</div>
              <p class="lede">
                Full-stack engineer who loves solving a good problem and shipping software
                that's kind to both users and developers. Live in Baltimore with my wife Elle,
                our 1-year-old son, and our dog Dobby. M.Div at SBTS on the side.
              </p>
              <div class="row"><span class="k">email</span><span>noahsundberg@gmail.com</span></div>
              <div class="row"><span class="k">based</span><span>Baltimore, MD</span></div>
              <div class="row"><span class="k">open_to</span><span>contract · side projects</span></div>
              <div class="row"><span class="k">languages</span><span>TypeScript · Kotlin · Java · Python · R</span></div>
              <div class="row"><span class="k">strengths</span><span>SpringBoot · Flink · Kafka · real-time analytics · Remix 3</span></div>

              <h3 style="margin-top: 1.25rem; font-size: 1rem; font-weight: 600;">Work</h3>
              <div class="row"><span class="k">sep 2025 –</span><span><b>Senior SWE (Technical Director)</b> · Visionist Inc., Columbia MD</span></div>
              <div class="row"><span class="k">2024 – 25</span><span><b>Staff SWE / Data Scientist (Team Lead)</b> · Visionist</span></div>
              <div class="row"><span class="k">2023 – 24</span><span><b>SWE / Data Scientist</b> · Visionist</span></div>
              <div class="row"><span class="k">2022 – 23</span><span><b>Consultant (Scrum Master)</b> · Elevate Credit, Raleigh NC</span></div>
              <div class="row"><span class="k">2021 – 22</span><span><b>Junior Accountant</b> · GrowthZone AMS, Nisswa MN</span></div>

              <h3 style="margin-top: 1.25rem; font-size: 1rem; font-weight: 600;">Education</h3>
              <div class="row"><span class="k">in prog.</span><span>M.Div · Southern Baptist Theological Seminary</span></div>
              <div class="row"><span class="k">2022 – 23</span><span>M.S. Analytics · NC State University</span></div>
              <div class="row"><span class="k">2019 – 22</span><span>B.B.A. Finance + Accounting · Stetson University</span></div>
            </Win>
          )}

          {/* PROJECTS WINDOW */}
          {projects && (
            <Win id={projects.id} state={projects}
                 active={top?.id === projects.id}
                 onFocus={() => focusWindow(projects.id)} onClose={() => closeWindow(projects.id)}
                 onMini={() => miniWindow(projects.id)} onMax={() => maximizeToggle(projects.id)}
                 title={projects.title}
                 onDrag={(x: number, y: number) => dragWindow(projects.id, x, y)}
                 onResize={(next) => resizeWindow(projects.id, next)}>
              {PROJECTS.map((p) => (
                // `href` is kept so right-click → "open in new tab" still works,
                // but the default click is hijacked to open inside a noahOS
                // browser window instead of a new browser tab.
                <a
                  key={p.slug}
                  class="project-card"
                  href={p.url}
                  rel="noreferrer"
                  mix={[on<HTMLAnchorElement>('click', (e) => {
                    // cmd/ctrl/middle/shift-click should still hit the OS default
                    // (new tab / new window) — those modifier keys are universal.
                    const me = e as MouseEvent
                    if (me.metaKey || me.ctrlKey || me.shiftKey || me.button === 1) return
                    e.preventDefault()
                    const b = spawnBrowser()
                    if (b) void navigateTo(b, p.url)
                  })]}
                >
                  <div class="t">{p.name}</div>
                  <div class="d">{p.desc}</div>
                  <div class="url">{p.url.replace(/^https?:\/\//, '')} ↗</div>
                </a>
              ))}
            </Win>
          )}

          {/* PHOTOS WINDOW */}
          {photos && (
            <Win id={photos.id} state={photos}
                 active={top?.id === photos.id}
                 onFocus={() => focusWindow(photos.id)} onClose={() => closeWindow(photos.id)}
                 onMini={() => miniWindow(photos.id)} onMax={() => maximizeToggle(photos.id)}
                 title={photos.title}
                 onDrag={(x: number, y: number) => dragWindow(photos.id, x, y)}
                 onResize={(next) => resizeWindow(photos.id, next)}>
              <div class="photo-grid">
                <div class="photo"><span>portrait</span></div>
                <div class="photo"><span>skiing</span></div>
                <div class="photo"><span>gym</span></div>
                <div class="photo"><span>+ more</span></div>
              </div>
              <p style="font-size:12px; color: var(--fg-dim); margin-top:1rem">
                Life outside the editor. Baltimore, Colorado powder, and time on the water with the family.
              </p>
            </Win>
          )}

          {/* BROWSER WINDOWS — one per instance */}
          {browsers.map((inst) => (
            <BrowserWindow
              key={inst.id}
              inst={inst}
              active={top?.id === inst.id}
              onFocus={() => focusWindow(inst.id)}
              onClose={() => closeWindow(inst.id)}
              onMini={() => miniWindow(inst.id)}
              onMax={() => maximizeToggle(inst.id)}
              onDrag={(x: number, y: number) => dragWindow(inst.id, x, y)}
              onResize={(next) => resizeWindow(inst.id, next)}
              onNavigate={(url: string) => { void navigateTo(inst, url) }}
              onBack={() => goBack(inst)}
              onForward={() => goForward(inst)}
              onReload={() => reload(inst)}
              onOpenNewTab={() => openInNewTab(inst)}
              onIframeLoad={() => onIframeLoad(inst)}
            />
          ))}

          {/* ABOUT PANEL */}
          {aboutOpen && (
            <div class="about-panel" style="position:fixed;top:30px;left:0;width:260px;background:var(--menu-bg);backdrop-filter:blur(24px) saturate(150%);border:1px solid var(--win-border);border-top:0;border-radius:0 0 8px 8px;box-shadow:0 8px 24px rgba(30,30,40,.14);padding:1rem;z-index:205;font-size:12.5px">
              <h4 style="margin:.3rem 0;font-size:1rem;font-weight:600">noahOS v0.1</h4>
              <div>A personal site by Noah Sundberg — Baltimore, MD.</div>
              <div style="font-family: var(--mono); color: var(--fg-dim); font-size:11px; margin-top:.4rem; line-height:1.5">
                Remix 3 · Cloudflare Workers<br />
                Chat: claude-haiku-4-5 (streaming)<br />
                © 2026 noah sundberg
              </div>
            </div>
          )}

          {/* DOCK */}
          <div class={`dock ${dockVisible ? '' : 'hide'}`}>
            <div class={`d term ${anyChatRunning ? 'running' : ''}`} title="Click to focus · double-click for a new chat" mix={[on<HTMLDivElement, 'click'>('click', multiAppClick('chat'))]}>❯_</div>
            <div class={`d res ${resume?.visible ? 'running' : ''}`} mix={[on('click', () => openSingleton('resume'))]}>📄</div>
            <div class={`d prj ${projects?.visible ? 'running' : ''}`} mix={[on('click', () => openSingleton('projects'))]}>✦</div>
            <div class={`d pho ${photos?.visible ? 'running' : ''}`} mix={[on('click', () => openSingleton('photos'))]}>◌</div>
            <div class={`d brw ${anyBrowserRunning ? 'running' : ''}`} aria-label="Browser" title="Click to focus · double-click for a new browser" mix={[on<HTMLDivElement, 'click'>('click', multiAppClick('browser'))]}>
              <GlobeIcon />
            </div>
            <div class="d mail" mix={[on('click', () => { window.location.href = 'mailto:noahsundberg@gmail.com' })]}>✉</div>
            <div class="d gh" aria-label="GitHub" mix={[on('click', () => { window.open('https://github.com/nrsundberg', '_blank') })]}>
              <GitHubIcon />
            </div>
          </div>
        </>
      )
    }
  }
)

// ---------- chat window component ----------

interface ChatWindowProps {
  inst: ChatInstance
  active: boolean
  onFocus: () => void
  onClose: () => void
  onMini: () => void
  onMax: () => void
  onDrag: (x: number, y: number) => void
  onResize: (next: { x?: number; y?: number; w?: number; h?: number }) => void
  onChatSubmit: (value: string) => void
  onTerminalRun: (value: string) => void
  onEnterTerminal: () => void
}

function ChatWindow() {
  return (props: ChatWindowProps) => {
    const { inst } = props
    const isTerm = inst.mode === 'terminal'
    return (
      <Win
        id={inst.id}
        state={inst}
        active={props.active}
        term
        onFocus={props.onFocus}
        onClose={props.onClose}
        onMini={props.onMini}
        onMax={props.onMax}
        title={isTerm ? `terminal — visitor@noahOS: ${inst.termCwd}` : inst.title}
        onDrag={props.onDrag}
        onResize={props.onResize}
      >
        {isTerm ? (
          <TerminalBody inst={inst} active={props.active} onTerminalRun={props.onTerminalRun} />
        ) : (
          <ChatBody
            inst={inst}
            active={props.active}
            onChatSubmit={props.onChatSubmit}
            onEnterTerminal={props.onEnterTerminal}
          />
        )}
      </Win>
    )
  }
}

// ---------- chat-mode body ----------

interface ChatBodyProps {
  inst: ChatInstance
  active: boolean
  onChatSubmit: (value: string) => void
  onEnterTerminal: () => void
}

function ChatBody(handle: Handle) {
  let inputNode: HTMLInputElement | null = null
  let hasFocusedOnce = false
  let seenFocusToken = -1

  function queueInputFocus(inst: ChatInstance, active: boolean, force = false) {
    handle.queueTask(() => {
      if (!inputNode || !active || inst.minimized || !inst.visible) return
      if (force || !hasFocusedOnce || seenFocusToken !== inst.inputFocusToken) {
        inputNode.focus({ preventScroll: true })
        hasFocusedOnce = true
        seenFocusToken = inst.inputFocusToken
      }
    })
  }

  return (props: ChatBodyProps) => {
    const { inst } = props
    queueInputFocus(inst, props.active)
    return (
      <div
        mix={[
          on<HTMLDivElement>('click', (e) => {
            const t = e.target as HTMLElement
            if (t.tagName === 'INPUT') return
            queueInputFocus(inst, props.active, true)
          }),
        ]}
      >
        <div class="line"><span class="g">noah@noahOS</span><span class="d">:~$</span> <span class="y">./chat</span></div>
        <div class="line d">· claude-haiku-4-5 · streaming · id: {inst.id}</div>
        <div class="line d">· context: resume.md + 6 projects · type `exit` for terminal</div>
        <div class="line">&nbsp;</div>
        {inst.messages.length === 0 && (
          <>
            <div class="line d">
              hi — i'm noah. ask me anything about my work, the projects in the dock, or whatever's on your mind.
            </div>
            <div class="line d" style="margin-top:.4rem">try one of these:</div>
            <div class="line" style="margin-left:1rem">
              <span class="b">·</span> <span class="y">what have you built?</span><br />
              <span class="b">·</span> <span class="y">what's your stack?</span><br />
              <span class="b">·</span> <span class="y">are you open to work?</span>
            </div>
          </>
        )}
        {inst.messages.map((m, i) => (
          <div key={`${inst.id}-msg-${i}`} class="line" style="margin:.4rem 0">
            {m.role === 'user' ? (
              <><span class="b">visitor ❯</span> {m.content}</>
            ) : (
              <span>{m.content}</span>
            )}
          </div>
        ))}
        {inst.chatError && <div class="line err" style="margin:.4rem 0">[{inst.chatError}]</div>}
        <form mix={[on<HTMLFormElement>('submit', (e) => {
          e.preventDefault()
          const input = e.currentTarget.querySelector('input')
          if (!input) return
          const v = input.value
          input.value = ''
          props.onChatSubmit(v)
          queueInputFocus(inst, props.active, true)
        })]}>
          <span class="g">visitor ❯</span>
          <input
            placeholder={inst.streaming ? '...' : "ask anything about noah's work (or type `exit`)"}
            maxlength={4000}
            name="msg"
            data-chat-input={inst.id}
            autocomplete="off"
            mix={[
              ref<HTMLInputElement>((node) => { inputNode = node }),
              // Ctrl+C in the chat input flips to terminal mode without sending.
              on<HTMLInputElement>('keydown', (e) => {
                const ke = e as KeyboardEvent
                if (ke.ctrlKey && ke.key.toLowerCase() === 'c') {
                  ke.preventDefault()
                  ;(e.currentTarget as HTMLInputElement).value = ''
                  props.onEnterTerminal()
                }
              }),
            ]}
          />
        </form>
      </div>
    )
  }
}

// ---------- terminal-mode body ----------

interface TerminalBodyProps {
  inst: ChatInstance
  active: boolean
  onTerminalRun: (value: string) => void
}

function TerminalBody(handle: Handle) {
  // Scroll the scrollback to the bottom after every render so new output is
  // always visible. The ref sticks around per-instance via the props closure.
  let bodyNode: HTMLDivElement | null = null
  let inputNode: HTMLInputElement | null = null
  let hasFocusedOnce = false
  let seenFocusToken = -1
  let shouldRefocus = false

  function queueTerminalFocus(inst: ChatInstance, active: boolean, force = false) {
    handle.queueTask(() => {
      if (bodyNode) bodyNode.scrollTop = bodyNode.scrollHeight
      // Autofocus the command input on first mount (e.g. when we swap from
      // chat-mode into terminal-mode, or when a new chat window opens and the
      // user presses Ctrl+C). Without this the user has to click the input
      // before typing — which reads as "the input is broken".
      if (inputNode && active && (force || shouldRefocus || !hasFocusedOnce || seenFocusToken !== inst.inputFocusToken)) {
        inputNode.focus({ preventScroll: true })
        hasFocusedOnce = true
        seenFocusToken = inst.inputFocusToken
        shouldRefocus = false
      }
    })
  }

  return (props: TerminalBodyProps) => {
    const { inst } = props
    queueTerminalFocus(inst, props.active)
    return (
      <div
        mix={[
          ref<HTMLDivElement>((node) => { bodyNode = node }),
          // Clicking anywhere in the terminal body refocuses the input — same
          // mental model as a real terminal emulator.
          on<HTMLDivElement>('click', (e) => {
            const t = e.target as HTMLElement
            if (t.tagName === 'INPUT') return
            queueTerminalFocus(inst, props.active, true)
          }),
        ]}
      >
        {inst.termLines.map((l, i) => {
          if (l.kind === 'prompt') {
            return (
              <div key={`${inst.id}-term-${i}`} class="line">
                <span class="g">visitor@noahOS</span>
                <span class="d"> {l.cwd ?? '/'} </span>
                <span class="g">$</span> {l.text}
              </div>
            )
          }
          if (l.kind === 'error') {
            return <div key={`${inst.id}-term-${i}`} class="line err">{l.text}</div>
          }
          return <div key={`${inst.id}-term-${i}`} class="line">{l.text}</div>
        })}
        <form mix={[on<HTMLFormElement>('submit', (e) => {
          e.preventDefault()
          const input = e.currentTarget.querySelector('input')
          if (!input) return
          const v = input.value
          input.value = ''
          shouldRefocus = true
          props.onTerminalRun(v)
          queueTerminalFocus(inst, props.active, true)
        })]}>
          <span class="g">visitor@noahOS</span>
          <span class="d"> {inst.termCwd} </span>
          <span class="g">$</span>
          <span class="caret" />
          <input
            placeholder="type a command — 'help', 'ls', 'cat resume.md'…"
            maxlength={4000}
            name="cmd"
            autocomplete="off"
            spellcheck={false}
            mix={[ref<HTMLInputElement>((node) => { inputNode = node })]}
          />
        </form>
      </div>
    )
  }
}

// ---------- browser window component ----------

interface BrowserWindowProps {
  inst: BrowserInstance
  active: boolean
  onFocus: () => void
  onClose: () => void
  onMini: () => void
  onMax: () => void
  onDrag: (x: number, y: number) => void
  onResize: (next: { x?: number; y?: number; w?: number; h?: number }) => void
  onNavigate: (url: string) => void
  onBack: () => void
  onForward: () => void
  onReload: () => void
  onOpenNewTab: () => void
  onIframeLoad: () => void
}

function BrowserWindow() {
  return (props: BrowserWindowProps) => {
    const { inst } = props
    return (
      <Win
        id={inst.id}
        state={inst}
        active={props.active}
        browser
        onFocus={props.onFocus}
        onClose={props.onClose}
        onMini={props.onMini}
        onMax={props.onMax}
        title={inst.title}
        onDrag={props.onDrag}
        onResize={props.onResize}
      >
        <div class="browser-pane">
          <div class="browser-nav">
            <button type="button" class="nav-btn" aria-label="Back"
              mix={[on<HTMLButtonElement>('click', () => props.onBack())]}>
              <ArrowLeftIcon />
            </button>
            <button type="button" class="nav-btn" aria-label="Forward"
              mix={[on<HTMLButtonElement>('click', () => props.onForward())]}>
              <ArrowRightIcon />
            </button>
            <button type="button" class="nav-btn" aria-label="Reload"
              mix={[on<HTMLButtonElement>('click', () => props.onReload())]}>
              <ReloadIcon />
            </button>
            <form class="browser-urlbar" mix={[on<HTMLFormElement>('submit', (e) => {
              e.preventDefault()
              const input = e.currentTarget.querySelector('input')
              if (!input) return
              props.onNavigate(input.value)
            })]}>
              <div class="globe" aria-hidden="true"><GlobeIcon /></div>
              <input
                type="text"
                placeholder="wikipedia.org, github.com, news.ycombinator.com…"
                maxlength={2000}
                autocomplete="off"
                spellcheck={false}
                name="url"
                mix={[
                  ref<HTMLInputElement>((node) => { inst.urlInputNode = node }),
                  on<HTMLInputElement>('keydown', (e) => {
                    if ((e as KeyboardEvent).key === 'Enter') {
                      e.preventDefault()
                      props.onNavigate((e.currentTarget as HTMLInputElement).value)
                    }
                  }),
                ]}
              />
              <button type="submit" class="go-btn">Go</button>
            </form>
          </div>
          <div class="browser-body">
            {inst.browseError && <div class="browser-error">[{inst.browseError}]</div>}

            {inst.iframeState === 'idle' && !inst.browseError && (
              <div class="browser-hint">
                <div class="h">Browser</div>
                Type a URL and hit enter.
                <br /><br />
                <span style="color:var(--fg-dim);font-size:12px">
                  Some sites won't load inside the window — when that happens you'll get
                  a preview card with an "open in new tab" button.
                </span>
              </div>
            )}

            {inst.iframeState === 'loading' && inst.currentUrl && (
              <div class="browser-frame-wrap">
                <div class="browser-loading">Loading {inst.currentUrl}…</div>
                <iframe
                  key={`${inst.currentUrl}-${inst.iframeNonce}`}
                  src={inst.currentUrl}
                  class="browser-iframe"
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
                  referrerpolicy="no-referrer"
                  mix={[on<HTMLIFrameElement>('load', () => props.onIframeLoad())]}
                />
              </div>
            )}

            {inst.iframeState === 'loaded' && inst.currentUrl && (
              <iframe
                key={`${inst.currentUrl}-${inst.iframeNonce}`}
                src={inst.currentUrl}
                class="browser-iframe"
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
                referrerpolicy="no-referrer"
                mix={[on<HTMLIFrameElement>('load', () => props.onIframeLoad())]}
              />
            )}

            {inst.iframeState === 'blocked' && inst.currentCard && (
              <BlockedCardView card={inst.currentCard} onOpen={props.onOpenNewTab} />
            )}

            {inst.iframeState === 'warning' && inst.currentCard && (
              <WarningCardView card={inst.currentCard} onOpen={props.onOpenNewTab} />
            )}
          </div>
        </div>
      </Win>
    )
  }
}

// ---------- generic Win frame ----------

interface WinProps {
  id: string
  state: BaseWin
  title: string
  active: boolean
  term?: boolean
  browser?: boolean
  onFocus: () => void
  onClose: () => void
  onMini: () => void
  onMax: () => void
  onDrag: (x: number, y: number) => void
  onResize: (next: { x?: number; y?: number; w?: number; h?: number }) => void
  children?: unknown
}

// The eight handle directions — determines which edges each handle moves.
type ResizeDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

function Win() {
  return (props: WinProps) => {
    const { state, title, active, term, browser, onFocus, onClose, onMini, onMax, onDrag, onResize, children } = props
    const cls =
      'win' +
      (active ? ' active' : ' inactive') +
      (term ? ' term' : '') +
      (browser ? ' browser' : '') +
      (state.visible ? '' : ' hide') +
      (state.minimized ? ' mini' : '')
    const style = `left:${state.x}px;top:${state.y}px;width:${state.w}px;height:${state.h}px;z-index:${state.z}`

    // Starts a resize drag along one of the 8 directions. We snapshot the
    // window's origin rect, then translate pointer delta into {x,y,w,h}
    // mutations that the parent applies via onResize().
    //
    // Pointer Events (instead of mouse) so touch + pen drags work the same
    // way without needing separate touch handlers. We capture the pointerId
    // from the down event and ignore subsequent pointermove/up/cancel events
    // whose pointerId doesn't match — keeps a second finger from hijacking
    // the drag.
    function beginResize(dir: ResizeDir) {
      return (ev: PointerEvent) => {
        // Don't let pointerdown bubble to the window's focus/drag handlers.
        ev.preventDefault()
        ev.stopPropagation()
        onFocus()
        const pointerId = ev.pointerId
        const startX = ev.clientX, startY = ev.clientY
        const origX = state.x, origY = state.y, origW = state.w, origH = state.h
        const move = (m: PointerEvent) => {
          if (m.pointerId !== pointerId) return
          const dx = m.clientX - startX
          const dy = m.clientY - startY
          const next: { x?: number; y?: number; w?: number; h?: number } = {}
          if (dir.includes('e')) next.w = origW + dx
          if (dir.includes('s')) next.h = origH + dy
          if (dir.includes('w')) {
            const w = Math.max(280, origW - dx)
            next.w = w
            next.x = origX + (origW - w)
          }
          if (dir.includes('n')) {
            const h = Math.max(180, origH - dy)
            next.h = h
            next.y = origY + (origH - h)
          }
          onResize(next)
        }
        const up = (u: PointerEvent) => {
          if (u.pointerId !== pointerId) return
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          window.removeEventListener('pointercancel', up)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
      }
    }

    return (
      <div class={cls} style={style} mix={[on<HTMLElement, 'pointerdown'>('pointerdown', () => onFocus())]}>
        <div
          class="title"
          mix={[
            on<HTMLElement, 'pointerdown'>('pointerdown', (ev) => {
              const target = ev.target as HTMLElement
              if (target.closest('.dots')) return
              const pointerId = ev.pointerId
              const startX = ev.clientX, startY = ev.clientY
              const origX = state.x, origY = state.y
              const move = (m: PointerEvent) => {
                if (m.pointerId !== pointerId) return
                onDrag(origX + m.clientX - startX, origY + m.clientY - startY)
              }
              const up = (u: PointerEvent) => {
                if (u.pointerId !== pointerId) return
                window.removeEventListener('pointermove', move)
                window.removeEventListener('pointerup', up)
                window.removeEventListener('pointercancel', up)
              }
              window.addEventListener('pointermove', move)
              window.addEventListener('pointerup', up)
              window.addEventListener('pointercancel', up)
              ev.preventDefault()
            }),
            on<HTMLElement, 'dblclick'>('dblclick', (ev) => {
              const target = ev.target as HTMLElement
              if (target.closest('.dots')) return
              ev.preventDefault()
              onMax()
            }),
          ]}
        >
          <div class="dots">
            <button type="button" aria-label="close" mix={[on<HTMLButtonElement>('click', (e) => { e.stopPropagation(); onClose() })]}>×</button>
            <button type="button" aria-label="minimize" mix={[on<HTMLButtonElement>('click', (e) => { e.stopPropagation(); onMini() })]}>−</button>
            <button type="button" aria-label="maximize" mix={[on<HTMLButtonElement>('click', (e) => { e.stopPropagation(); onMax() })]}>+</button>
          </div>
          <div class="t">{title}</div>
        </div>
        <div class="body" mix={[on<HTMLDivElement, 'pointerdown'>('pointerdown', () => onFocus())]}>{children as never}</div>
        {browser && !active && state.visible && !state.minimized && (
          <div
            class="activation-shield"
            aria-hidden="true"
            mix={[on<HTMLDivElement, 'pointerdown'>('pointerdown', (ev) => {
              ev.preventDefault()
              ev.stopPropagation()
              onFocus()
            })]}
          />
        )}
        {/* 8 resize handles — 4 edges + 4 corners */}
        <div class="resize n"  mix={[on<HTMLDivElement, 'pointerdown'>('pointerdown', beginResize('n'))]}  />
        <div class="resize s"  mix={[on<HTMLDivElement, 'pointerdown'>('pointerdown', beginResize('s'))]}  />
        <div class="resize e"  mix={[on<HTMLDivElement, 'pointerdown'>('pointerdown', beginResize('e'))]}  />
        <div class="resize w"  mix={[on<HTMLDivElement, 'pointerdown'>('pointerdown', beginResize('w'))]}  />
        <div class="resize ne" mix={[on<HTMLDivElement, 'pointerdown'>('pointerdown', beginResize('ne'))]} />
        <div class="resize nw" mix={[on<HTMLDivElement, 'pointerdown'>('pointerdown', beginResize('nw'))]} />
        <div class="resize se" mix={[on<HTMLDivElement, 'pointerdown'>('pointerdown', beginResize('se'))]} />
        <div class="resize sw" mix={[on<HTMLDivElement, 'pointerdown'>('pointerdown', beginResize('sw'))]} />
      </div>
    )
  }
}

// ---------- menu + items ----------

interface MenuButtonProps {
  k: MenuKey
  open: MenuKey | null
  onToggle: (k: MenuKey) => void
  label: string
  btnClass?: string
  children?: unknown
}

function MenuButton() {
  return (props: MenuButtonProps) => (
    <div class={`menu ${props.open === props.k ? 'open' : ''}`}>
      <button
        type="button"
        class={`menu-btn ${props.btnClass ?? ''}`}
        mix={[on<HTMLButtonElement>('click', (e) => { e.stopPropagation(); props.onToggle(props.k) })]}
      >
        {props.label}
      </button>
      <div class="dropdown">{props.children as never}</div>
    </div>
  )
}

interface ItemProps {
  label: string
  kbd?: string
  disabled?: boolean
  check?: boolean
  onClick?: () => void
}

function Item() {
  return (props: ItemProps) => {
    const cls = 'item' + (props.disabled ? ' disabled' : '') + (props.check ? ' check' : '')
    return (
      <div class={cls} mix={props.onClick && !props.disabled ? [on('click', props.onClick)] : []}>
        <span>{props.label}</span>
        {props.kbd && <span class="kbd">{props.kbd}</span>}
      </div>
    )
  }
}

// Compass/globe glyph — stroke-based, 24x24 viewBox, currentColor.
function GlobeIcon() {
  return () => (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
         stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3a13.5 13.5 0 0 1 0 18" />
      <path d="M12 3a13.5 13.5 0 0 0 0 18" />
    </svg>
  )
}

// Browser toolbar arrows — stroke-based, 24x24 viewBox, currentColor. Matched
// pair so "back" and "forward" read as mirror images.
function ArrowLeftIcon() {
  return () => (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
         stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M15 6l-6 6 6 6" />
    </svg>
  )
}
function ArrowRightIcon() {
  return () => (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
         stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  )
}
// Reload — a full circle arrow. Reads as refresh without the CSS jank of
// centering the `⟳` glyph.
function ReloadIcon() {
  return () => (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
         stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M4 12a8 8 0 0 1 13.66-5.66L20 8" />
      <path d="M20 3v5h-5" />
      <path d="M20 12a8 8 0 0 1-13.66 5.66L4 16" />
      <path d="M4 21v-5h5" />
    </svg>
  )
}

// Official GitHub mark — fill-based, currentColor. Used in the dock.
function GitHubIcon() {
  return () => (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5C5.73.5.75 5.48.75 11.75c0 4.98 3.23 9.2 7.7 10.7.56.1.77-.24.77-.54 0-.27-.01-1.16-.02-2.1-3.14.68-3.8-1.34-3.8-1.34-.51-1.3-1.25-1.65-1.25-1.65-1.02-.7.08-.68.08-.68 1.13.08 1.73 1.16 1.73 1.16 1 1.73 2.64 1.23 3.28.94.1-.73.4-1.23.72-1.51-2.5-.28-5.14-1.25-5.14-5.57 0-1.23.44-2.24 1.16-3.03-.12-.29-.5-1.43.1-2.99 0 0 .95-.3 3.1 1.16.9-.25 1.87-.38 2.83-.38.96 0 1.93.13 2.83.38 2.15-1.46 3.1-1.16 3.1-1.16.6 1.56.22 2.7.1 2.99.72.79 1.16 1.8 1.16 3.03 0 4.33-2.64 5.28-5.16 5.56.41.35.77 1.04.77 2.1 0 1.52-.01 2.74-.01 3.12 0 .3.2.65.78.54 4.47-1.5 7.7-5.72 7.7-10.7C23.25 5.48 18.27.5 12 .5Z"/>
    </svg>
  )
}

// Shown when the site refused to be iframed (X-Frame-Options / CSP / timeout).
function BlockedCardView() {
  return ({ card, onOpen }: { card: BrowseCard; onOpen: () => void }) => {
    const hostname = (() => { try { return new URL(card.url).hostname } catch { return card.url } })()
    return (
      <div class="browser-card safe">
        {card.image && (
          <div class="img" style={`background-image:url(${JSON.stringify(card.image)})`} />
        )}
        <div class="meta">
          <div class="verdict-row">
            <span class="browser-verdict blocked-embed">can't embed</span>
            <span class="reason">this site refuses to be loaded inline</span>
          </div>
          <div class="t">{card.title || hostname}</div>
          {card.description && <div class="d">{card.description}</div>}
          <div class="u">{card.url}</div>
        </div>
        <div class="actions">
          <button
            type="button"
            class="open"
            mix={[on<HTMLButtonElement>('click', () => onOpen())]}
          >Open in new tab ↗</button>
          {card.status != null && (
            <span style="font-family:var(--mono);font-size:11px;color:var(--fg-dim)">http {card.status}</span>
          )}
        </div>
      </div>
    )
  }
}

// Shown when Haiku's verdict was 'suspicious' or 'blocked' — don't render the iframe at all.
function WarningCardView() {
  return ({ card, onOpen }: { card: BrowseCard; onOpen: () => void }) => {
    return (
      <div class={`browser-card ${card.verdict}`}>
        <div class="meta">
          <div class="verdict-row">
            <span class={`browser-verdict ${card.verdict}`}>{card.verdict}</span>
            <span class="reason">{card.reason || '—'}</span>
          </div>
          <div class="u">{card.url}</div>
        </div>
        {card.verdict === 'suspicious' && (
          <div class="actions">
            <button
              type="button"
              class="open warn"
              mix={[on<HTMLButtonElement>('click', () => onOpen())]}
            >Open anyway in new tab ↗</button>
          </div>
        )}
        {card.error && <div class="err">[{card.error}]</div>}
      </div>
    )
  }
}
