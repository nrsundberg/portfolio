/**
 * Middleware that makes Cloudflare's `env` and `ctx` available to controllers
 * and downstream middleware via a ContextKey.
 *
 * The worker entry point (workers/app.ts) seeds the context with the bindings
 * before calling router.fetch(). Controllers retrieve them with:
 *
 *   const { env, ctx } = context.get(CloudflareBindings)
 */
import { createContextKey, type Middleware } from 'remix/fetch-router'

export interface CloudflareBindingsValue {
  env: Env
  ctx: ExecutionContext
}

export const CloudflareBindings = createContextKey<CloudflareBindingsValue>()

type SetCloudflareContextTransform = readonly [readonly [typeof CloudflareBindings, CloudflareBindingsValue]]

/**
 * Seeding middleware — if the worker entry doesn't pre-set the binding, this
 * is a fallback that pulls it from the request context shim. In practice the
 * worker entry sets it directly; this middleware exists so local tests can
 * inject a stub.
 */
export function cloudflare(bindings: CloudflareBindingsValue): Middleware<any, any, SetCloudflareContextTransform> {
  return async (context, next) => {
    context.set(CloudflareBindings, bindings)
    return next()
  }
}
