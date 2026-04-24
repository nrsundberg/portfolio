import type { BuildAction } from 'remix/fetch-router'
import type { routes } from '../routes.ts'
import { Document } from '../ui/document.tsx'
import { Desktop } from '../assets/desktop.tsx'
import { render } from '../utils/render.tsx'

export const home: BuildAction<'GET', typeof routes.home> = {
  async handler() {
    return render(
      <HomePage />,
      { headers: { 'Cache-Control': 'no-store' } }
    )
  },
}

function HomePage() {
  return () => (
    <Document
      title="noah sundberg — noahOS"
      description="Noah Sundberg's personal site, styled as a tiny operating system. Chat with me about my work."
      entryScript="/assets/entry.js"
    >
      <Desktop />
    </Document>
  )
}
