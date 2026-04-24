/**
 * Helper to render a Remix component tree to an HTML Response.
 * Equivalent to bookstore demo's utils/render.tsx.
 */
import type { RemixNode } from 'remix/component'
import { renderToStream } from 'remix/component/server'

export interface RenderOptions {
  status?: number
  headers?: HeadersInit
}

export function render(node: RemixNode, options: RenderOptions = {}): Response {
  // No resolveFrame: this app doesn't use frames (yet). Passing an explicit
  // `() => undefined` would throw when a frame got rendered without content.
  const stream = renderToStream(node)
  const headers = new Headers(options.headers)
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'text/html; charset=utf-8')
  return new Response(stream, { status: options.status ?? 200, headers })
}
