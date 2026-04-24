/**
 * Cloudflare Workers entry point for Remix 3.
 *
 * Remix 3's fetch-router doesn't expose a per-request context-seed API, so we
 * build the router per request inside this handler and let the first middleware
 * (`cloudflare(bindings)`) stash `env` and `ctx` into a ContextKey that
 * downstream middleware and controllers can read.
 */
import { createAppRouter } from '../app/router.ts'

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      const router = createAppRouter({ env, ctx })
      return await router.fetch(request)
    } catch (error) {
      console.error('unhandled error in worker:', error)
      return new Response('internal server error', { status: 500 })
    }
  },
} satisfies ExportedHandler<Env>
