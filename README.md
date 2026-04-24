# noah-dev (noahOS) — Remix 3 + Cloudflare Workers

Noah Sundberg's personal site. OS-desktop UI with a streaming AI chat, visit tracking, admin dashboard. Deployed to Cloudflare Workers, backed by D1.

Built on [**Remix 3**](https://github.com/remix-run/remix) (`remix@next`) — the new HTML-first, Fetch-based framework. This is one of the first public Remix 3 + Workers apps. The scaffold pattern is documented in [`TEMPLATE.md`](./TEMPLATE.md) in case we want to extract it as a starter template.

## Stack

- **Framework:** Remix 3 (`remix@next`) — `fetch-router` + `component` + `session`
- **Runtime:** Cloudflare Workers (no `node-fetch-server`, direct `fetch()` export)
- **Database:** D1 (direct `env.DB.prepare()` — we skip `data-table-sqlite` because it uses `better-sqlite3`, Node-only)
- **Session storage:** D1-backed, implemented in `app/middleware/session.ts`
- **Rate limiting:** Cloudflare's Workers Rate Limit binding
- **LLM:** Claude Haiku 4.5 via `@anthropic-ai/sdk` with prompt caching on the reference block

## File map (bookstore-style layout, per `skills/remix-project-layout`)

```
workers/app.ts                         worker entry; calls router.fetch(req) with env/ctx in context
app/
├── routes.ts                          route tree (home, /api/chat, /admin/*)
├── router.ts                          middleware stack + route→controller mapping
├── controllers/
│   ├── home.tsx                       SSRs the OS desktop shell
│   ├── api/controller.ts              POST /api/chat — streams Claude Haiku via SSE
│   └── admin/controller.tsx           all admin routes (login, overview, visits, chats)
├── ui/
│   ├── document.tsx                   HTML shell (<head>, <body>, styles)
│   ├── admin-shell.tsx                admin pages layout
│   └── styles.ts                      global CSS (inlined in <style>)
├── assets/
│   ├── entry.tsx                      browser bootstrap (run().ready())
│   └── desktop.tsx                    hydrated island — menubar, dock, windows, chat streaming, drag
├── middleware/
│   ├── cloudflare.ts                  ContextKey for env/ctx
│   ├── database.ts                    exposes D1 via ContextKey
│   ├── session.ts                     D1-backed SessionStorage + cookie
│   ├── visit-log.ts                   non-blocking page-view logging
│   └── admin-auth.ts                  requireAdmin guard
├── data/
│   ├── schema.ts                      TS types matching D1 tables
│   └── queries.ts                     typed D1 query helpers
└── utils/
    ├── render.tsx                     JSX → streaming HTML Response
    ├── prompt.ts                      system prompt + CHAT_LIMITS
    └── hash.ts                        SHA-256 IP hashing

migrations/0001_initial.sql            visits · chat_sessions · chat_messages · session_store
wrangler.jsonc                         CF config (D1, rate-limit binding, assets)
```

## Setup

```bash
cd ~/personal/dev/noah-dev-r3
pnpm install

# 1. Create D1 DB
npx wrangler d1 create noah_dev
# paste the returned `database_id` into wrangler.jsonc

# 2. Apply migrations locally
pnpm run db:migrate:local

# 3. Local secrets
cp .dev.vars.example .dev.vars
# fill in ANTHROPIC_API_KEY, ADMIN_PASSWORD, SESSION_SECRET, IP_HASH_SALT
# for random values: openssl rand -hex 32

# 4. Build client assets (needed for hydration)
pnpm run build:assets

# 5. Run
pnpm run dev
# → http://localhost:8787
```

During development, run `pnpm run build:assets:watch` in a second terminal so hydrated components rebuild on save.

## Deploy

```bash
# production secrets
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
npx wrangler secret put IP_HASH_SALT

# remote migrations
pnpm run db:migrate:remote

# ship
pnpm run deploy
```

## Cost guardrails (live, not TODOs)

All in `app/utils/prompt.ts::CHAT_LIMITS`:

| limit | value | why |
|---|---|---|
| `model` | `claude-haiku-4-5` | 5× cheaper than Sonnet |
| `max_tokens` | 512 | caps worst-case output |
| `maxInputChars` | 4,000 | kills token-stuffing |
| `maxTurnsPerSession` | 30 | visitor can't loop forever |
| `maxTurnsPerIpPerDay` | 40 | per-IP daily budget (D1-enforced) |
| `CHAT_RL` | 20 req / 60s per IP | CF rate-limit binding |
| prompt caching | system reference block | ~90% input-token savings on repeat calls |

Rough Haiku cost: **~$1–4/month at 1,000 chats** with caching. Live USD estimate on `/admin`.

## Fill-in-the-blanks

Before launch:

1. `app/utils/prompt.ts` — each of the 6 `[Fill in]` project blocks needs 2–3 real sentences. Paste resume into `--- RESUME ---` once you have it.
2. `app/assets/desktop.tsx` — `PROJECTS` array at the top has placeholder descriptions.
3. `public/photos/` — drop real portrait/skiing/gym images and update the `<div class="photo">` blocks in desktop.tsx.
4. `wrangler.jsonc` — paste your D1 `database_id` after `wrangler d1 create`.

## Known gaps / first-mover warnings

Remix 3 is brand new. Several things are uncharted:

- **Per-request router creation.** `fetch-router` doesn't expose a per-request context-seed API, so `workers/app.ts` builds the router via `createAppRouter({ env, ctx })` on every request. The first middleware (`cloudflare(bindings)`) stashes them into a ContextKey. If Remix ships an official `initialContext` option later, collapse to a single module-level router.
- **D1-backed `SessionStorage`** — hand-rolled in `app/middleware/session.ts` because no Workers-compatible storage ships with Remix 3. `save()` handles `session.destroyed`, `session.deleteId`, and `session.dirty` per the real SessionStorage interface.
- **`@anthropic-ai/sdk` usage fields** — `cache_read_input_tokens` / `cache_creation_input_tokens` field names moved around between SDK versions. Two `@ts-expect-error` directives flag where to fix if TypeScript complains.
- **JSX runtime.** `jsxImportSource` is set to `remix/component`. Components use `class` not `className`; inline styles can be objects (idiomatic: `mix={[css({...})]}`) or strings. If your editor's React plugin complains, it's lying.
- **Unverified API surfaces** — `renderToStream`'s `resolveClientEntry` option (needed when streaming `clientEntry` islands in SSR) isn't fully wired yet. If hydration doesn't pick up after `build:assets`, this is the first place to look.
