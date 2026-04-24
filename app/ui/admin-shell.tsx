import type { RemixNode } from 'remix/component'
import { Document } from './document.tsx'

export interface AdminShellProps {
  active: 'overview' | 'visits' | 'chats' | 'browses'
  children?: RemixNode
}

export function AdminShell() {
  return ({ active, children }: AdminShellProps) => (
    <Document title={`admin · ${active}`}>
      <div class="admin">
        <div class="admin-shell">
          <header class="admin-head">
            <h1>noahOS · admin</h1>
            <nav>
              <a href="/admin" class={active === 'overview' ? 'active' : ''}>overview</a>
              <a href="/admin/visits" class={active === 'visits' ? 'active' : ''}>visits</a>
              <a href="/admin/chats" class={active === 'chats' ? 'active' : ''}>chats</a>
              <a href="/admin/browses" class={active === 'browses' ? 'active' : ''}>browses</a>
              <form method="post" action="/admin/logout" style="display:inline">
                <button
                  type="submit"
                  style="background:transparent;border:0;color:#6a6a74;font-family:var(--mono);font-size:12.5px;cursor:pointer;padding:0"
                >logout</button>
              </form>
            </nav>
          </header>
          {children}
        </div>
      </div>
    </Document>
  )
}
