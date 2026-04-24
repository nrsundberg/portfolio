import { createRouter } from 'remix/fetch-router'
import { formData } from 'remix/form-data-middleware'
import { logger } from 'remix/logger-middleware'

import { routes } from './routes.ts'

import { cloudflare, type CloudflareBindingsValue } from './middleware/cloudflare.ts'
import { loadDatabase } from './middleware/database.ts'
import { d1Session } from './middleware/session.ts'
import { visitLog } from './middleware/visit-log.ts'

import { home } from './controllers/home.tsx'
import apiController from './controllers/api/controller.ts'
import adminController from './controllers/admin/controller.tsx'

/**
 * Per-request router factory. Called from workers/app.ts with the current
 * Cloudflare `env` and `ctx`. The first middleware seeds the request context
 * with those bindings so downstream middleware + controllers can access them
 * via `context.get(CloudflareBindings)`.
 *
 * We recreate the router per request instead of hoisting it to module scope,
 * because fetch-router doesn't expose a per-request context-seed mechanism
 * and we need env/ctx to vary per request.
 */
export function createAppRouter(bindings: CloudflareBindingsValue) {
  const router = createRouter({
    middleware: [
      cloudflare(bindings),   // seed env/ctx first so everyone downstream can read them
      logger(),
      formData(),             // parse body BEFORE session (session may not need body, but this matches bookstore order)
      d1Session(),
      loadDatabase(),
      visitLog(),
    ],
  })

  router.get(routes.assets, () => new Response('asset not found', { status: 404 }))
  // The router's context is widened by our middleware (FormData, Session, CloudflareBindings, DB).
  // Each controller is typed against the plain RequestContext — `router.map`'s generic overloads
  // treat RequestContext<{}, []> as invariant vs RequestContext<{}, [...entries]>, so we cast to
  // the shared `map` signature to bypass that structural mismatch.
  const map = router.map as unknown as (target: unknown, handler: unknown) => void
  map(routes.home, home)
  map(routes.api, apiController)
  map(routes.admin, adminController)

  return router
}
