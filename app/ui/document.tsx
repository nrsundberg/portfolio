import type { RemixNode } from 'remix/component'

export interface DocumentProps {
  title?: string
  description?: string
  entryScript?: string
  children?: RemixNode
}

/**
 * Bookstore-style document builder: outer fn runs once, inner render fn per render.
 * CSS is served as a static file from public/app.css — Remix 3's JSX runtime
 * doesn't honor React's `dangerouslySetInnerHTML`, so inline <style> gets escaped.
 */
export function Document() {
  return ({ title = 'noahOS — noah sundberg', description, entryScript, children }: DocumentProps) => (
    <html lang="en">
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>{title}</title>
        {description && <meta name="description" content={description} />}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700&family=Inter:wght@400;500;600&family=Instrument+Serif:ital@0;1&display=swap"
        />
        <link rel="stylesheet" href="/app.css" />
        {entryScript && <script type="module" async src={entryScript} />}
      </head>
      <body>{children}</body>
    </html>
  )
}
