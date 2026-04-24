# Template notes — Remix 3 + Cloudflare Workers

This file is a design log for the Remix 3 + Cloudflare Workers scaffolding pattern. If this app works well, the scaffold below should be extractable into a starter template (and potentially upstreamed to the Remix or Cloudflare examples).

## What Remix 3 gives you out of the box

- `fetch-router` — Web Fetch-native router. `router.fetch(request)` returns `Promise<Response>`. Zero Node dependencies.
- `component` — HTML-first UI lib with `setup(handle) → render(props)` shape, `mix={[on, css, ref]}`, and `clientEntry()` for hydrated islands.
- `session` + `cookie` + `session-middleware` — session primitives, but with **only** in-memory, filesystem, memcache, and redis storage adapters.
- `data-table` / `data-schema` — for ORMs and validation. The SQLite adapter uses `better-sqlite3` (Node only).

## What it doesn't give you (the CF gaps we had to fill)

### 1. The Workers entry point

There's no official adapter. We wrote a minimal one:

```ts
// workers/app.ts
import { CloudflareBindings } from '../app/middleware/cloudflare.ts'
import { router } from '../app/router.ts'

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return router.fetch(request, {
      initialValues: new Map([[CloudflareBindings, { env, ctx }]]),
    } as unknown as never)
  },
} satisfies ExportedHandler<Env>
```

The `initialValues` option pre-seeds the request context with the Cloudflare `env` and `ctx`. Any controller/middleware can pull them out via `context.get(CloudflareBindings)`. **If `fetch-router` later gains a first-class way to pass per-request context data, swap to it.**

### 2. D1 access

`data-table-sqlite` is Node-only (uses `better-sqlite3`). For D1, we use the binding directly:

```ts
// app/middleware/database.ts
export const DB = createContextKey<D1Database>('db')

export function loadDatabase(): Middleware {
  return async (context, next) => {
    const { env } = context.get(CloudflareBindings)
    context.set(DB, env.DB)
    return next()
  }
}
```

Controllers do `get(DB).prepare("SELECT ...").bind(x).all()`. No ORM, no adapter.

### 3. D1-backed SessionStorage

Remix 3's `SessionStorage` interface has three methods: `read(cookieValue)`, `save(session)`, `destroy(session)`. We implemented it against D1 in `app/middleware/session.ts::createD1SessionStorage`. **This is probably the single most template-worthy file in the repo** — it's exactly what every Remix 3 + Workers app will need.

The cookie only stores the session id; data lives server-side in a `session_store` table. Benefits over pure cookie storage:
- No 4KB cap
- Server-side invalidation by deleting rows
- Works with `session.regenerateId()` for login/privilege changes

### 4. Rate limiting

Cloudflare's Workers Rate Limit binding (GA Sept 2025) is lightweight and Worker-native:

```jsonc
"unsafe": {
  "bindings": [
    { "name": "CHAT_RL", "type": "ratelimit", "namespace_id": "1001",
      "simple": { "limit": 20, "period": 60 } }
  ]
}
```

```ts
const { success } = await env.CHAT_RL.limit({ key: ipHash })
if (!success) return new Response('slow down', { status: 429 })
```

No middleware abstraction needed — call it at the top of the routes that need it.

### 5. Streaming chat endpoint

The `demos/sse` pattern works unchanged. We stream Claude tokens as SSE events:

```ts
const readable = new ReadableStream<Uint8Array>({
  async start(controller) {
    request.signal.addEventListener('abort', () => { try { controller.close() } catch {} })
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        controller.enqueue(encoder.encode(`event: token\ndata: ${JSON.stringify({ text: event.delta.text })}\n\n`))
      }
    }
    controller.close()
    // Persist transcript via ctx.waitUntil so it doesn't block the final bytes
  },
})
return new Response(readable, { headers: { 'Content-Type': 'text/event-stream', ... } })
```

### 6. Static assets

Cloudflare's `ASSETS` binding intercepts `/assets/*` before your Worker runs. Put built files in `public/` and declare:

```jsonc
"assets": { "directory": "./public", "binding": "ASSETS" }
```

Client-entry bundles (from `app/assets/*.tsx` via esbuild) output to `public/assets/` and are served by Cloudflare directly at the edge — no Worker trip for static files.

### 7. esbuild for client bundles

Remix 3's `clientEntry(url, Component)` references a built chunk. We build them with esbuild, matching `demos/sse`:

```jsonc
"build:assets": "esbuild app/assets/*.tsx --outbase=app/assets --outdir=public/assets --bundle --minify --splitting --format=esm --entry-names='[dir]/[name]' --chunk-names='chunks/[name]-[hash]' --sourcemap"
```

## Scaffold shape

```
<project>/
├── wrangler.jsonc            # CF config — D1, rate-limit, assets binding
├── workers/app.ts            # Workers entry — 20 lines
├── package.json              # remix@next + @anthropic-ai/sdk + esbuild + wrangler
├── tsconfig.json             # jsxImportSource: "remix/component"
├── .dev.vars.example         # ANTHROPIC_API_KEY, ADMIN_PASSWORD, SESSION_SECRET, IP_HASH_SALT
├── public/                   # static assets (served by CF ASSETS binding)
├── migrations/0001_initial.sql   # D1 schema: visits, chat_sessions, chat_messages, session_store
└── app/
    ├── routes.ts
    ├── router.ts
    ├── controllers/{home.tsx, api/controller.ts, admin/controller.tsx}
    ├── ui/{document.tsx, admin-shell.tsx, styles.ts}
    ├── assets/{entry.tsx, desktop.tsx}
    ├── middleware/{cloudflare.ts, database.ts, session.ts, visit-log.ts, admin-auth.ts}
    ├── data/{schema.ts, queries.ts}
    └── utils/{render.tsx, hash.ts, prompt.ts}
```

## Conventions followed

From `skills/remix-project-layout/SKILL.md`:

- Directories: `app/{controllers,ui,assets,middleware,data,utils}` — no `lib/`, no `components/`.
- Controllers: flat file for single-action, `<name>/controller.tsx` for multi-action.
- Controller shape: `export default { actions: {...} } satisfies Controller<typeof routes.foo>`.
- Leaf action shape: `export const home: BuildAction<'GET', typeof routes.home> = { handler() {...} }`.
- Shared UI in `app/ui/`, route-local UI next to the controller, hydrated islands in `app/assets/`.

From `skills/remix-ui/SKILL.md`:

- Components: `function C(handle, setup?) { setup work; return (props) => jsx }`.
- State: plain variables in setup scope; explicit `handle.update()` to rerender.
- Events: `mix={[on('click', handler)]}` — never inline `onclick`.
- Global listeners: `addEventListeners(target, handle.signal, {...})` so they auto-clean when the component unmounts.
- Styling: `css({...})` mixin for static rules; inline `style` for dynamic values.
- JSX uses `class` not `className` (Remix 3's JSX runtime is its own, not React).

## If extracting this as a template

The "generic" files that don't depend on Noah-specific content:

- `workers/app.ts`
- `wrangler.jsonc` (clear the `database_id`, swap `name`)
- `package.json` (rename)
- `tsconfig.json`
- `.dev.vars.example`
- `migrations/0001_initial.sql` (scope to `visits`, `chat_sessions`, `chat_messages`, `session_store` — these are broadly useful)
- `app/middleware/*` — **all five middleware files are template-ready**
- `app/routes.ts` (strip admin for a minimal template; keep it for a "batteries included" template)
- `app/router.ts`
- `app/data/queries.ts` + `app/data/schema.ts`
- `app/utils/{render.tsx, hash.ts}`
- `app/ui/document.tsx` (strip styles.ts import)
- `app/assets/entry.tsx` (the bootstrap)
- `app/controllers/api/controller.ts` (as a "streaming chat reference implementation")
- `app/controllers/admin/controller.tsx` (as an "admin dashboard reference")

The Noah-specific content to strip:

- `app/assets/desktop.tsx` — the OS desktop UI
- `app/ui/styles.ts` — noahOS-specific CSS
- `app/utils/prompt.ts` — Noah's system prompt
- `app/controllers/home.tsx` — replace with a minimal "hello world" controller

That's the diff between "noah-dev-r3" and a clean template.
