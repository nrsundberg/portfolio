/**
 * Global CSS for noahOS. Served inline via <style> in the document.
 * Ported from the OS desktop mockup.
 */
export const GLOBAL_CSS = `
:root {
  --fg: #1a1a1f;
  --fg-dim: #6a6a74;
  --bg: #eae5d7;
  --win-bg: rgba(255, 255, 255, 0.72);
  --win-border: rgba(30, 30, 40, 0.12);
  --menu-bg: rgba(255, 255, 255, 0.92);
  --accent: #ea6a3a;
  --accent-2: #3a7aea;
  --accent-3: #3a9f6a;
  --mono: "JetBrains Mono", ui-monospace, monospace;
  --sans: "Inter", ui-sans-serif, system-ui, sans-serif;
  --serif: "Instrument Serif", ui-serif, serif;
}
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; font-family: var(--sans); color: var(--fg); user-select: none; }
body {
  overflow: hidden;
  background:
    radial-gradient(ellipse at 20% 10%, #f3e8b8 0%, transparent 55%),
    radial-gradient(ellipse at 85% 90%, #e7b99b 0%, transparent 55%),
    radial-gradient(ellipse at 60% 40%, #f0d9c1 0%, #d7c4ae 100%);
}
body::before {
  content: ""; position: fixed; inset: 0; pointer-events: none;
  background: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n'><feTurbulence baseFrequency='0.9' numOctaves='2'/></filter><rect width='100%25' height='100%25' filter='url(%23n)' opacity='0.5'/></svg>");
  mix-blend-mode: overlay; opacity: 0.08;
}

.menubar {
  position: fixed; top: 0; left: 0; right: 0; height: 30px;
  background: rgba(255, 255, 255, 0.55); backdrop-filter: blur(20px) saturate(140%);
  border-bottom: 1px solid var(--win-border);
  display: flex; align-items: center; gap: 0.15rem; padding: 0 0.6rem;
  font-size: 13px; z-index: 200;
}
.menubar .apple { font-size: 14px; padding: 0 0.5rem; }
.menubar .brand { font-weight: 600; padding: 0 0.6rem; }
.menubar .spacer { flex: 1; }
.menubar .clock { font-family: var(--mono); font-size: 12px; color: var(--fg-dim); padding: 0 0.5rem; }
.menubar .status-icon { font-family: var(--mono); font-size: 12px; padding: 0 0.4rem; color: var(--fg-dim); cursor: default; }
.menu { position: relative; }
.menu-btn {
  padding: 4px 10px; border-radius: 5px; cursor: pointer;
  background: transparent; border: 0; font: inherit; color: inherit;
}
.menu-btn:hover, .menu.open .menu-btn { background: rgba(30, 30, 40, 0.08); }
.menu.open .menu-btn { background: var(--fg); color: white; }
.dropdown {
  position: absolute; top: calc(100% + 2px); left: 0; min-width: 230px;
  background: var(--menu-bg); backdrop-filter: blur(24px) saturate(150%);
  border: 1px solid var(--win-border); border-radius: 8px;
  box-shadow: 0 10px 32px rgba(30, 30, 40, 0.18); padding: 6px;
  display: none; z-index: 210;
}
.menu.open .dropdown { display: block; }
.dropdown .item {
  display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 0.5rem;
  padding: 5px 12px; border-radius: 5px; cursor: pointer; font-size: 13px;
  color: inherit; text-decoration: none; white-space: nowrap;
}
.dropdown .item:hover { background: var(--accent-2); color: white; }
.dropdown .item.check::before { content: "✓"; color: var(--fg-dim); font-size: 11px; width: 11px; text-align: center; }
.dropdown .item:not(.check)::before { content: ""; display: inline-block; width: 11px; }
.dropdown .item:hover.check::before { color: white; }
.dropdown .item.disabled { color: var(--fg-dim); pointer-events: none; }
.dropdown .item .kbd { font-family: var(--mono); font-size: 11px; color: var(--fg-dim); }
.dropdown .item:hover .kbd { color: rgba(255,255,255,0.85); }
.dropdown hr { border: 0; border-top: 1px solid var(--win-border); margin: 4px; }

.icons { position: fixed; top: 52px; right: 1rem; display: grid; gap: 0.9rem; z-index: 1; }
.icon { display: grid; justify-items: center; gap: 0.25rem; width: 76px; cursor: pointer; }
.icon .glyph {
  width: 54px; height: 54px; border-radius: 12px; display: grid; place-items: center;
  border: 1px solid rgba(0,0,0,0.08);
  box-shadow: 0 4px 12px rgba(30,30,40,0.08), 0 1px 0 rgba(255,255,255,0.5) inset;
  transition: scale 140ms ease, translate 140ms ease;
}
.icon.resume .glyph { background: linear-gradient(145deg, #fff, #f0ece0); color: var(--fg); }
.icon.projects .glyph { background: linear-gradient(145deg, #ffe9dc, #f5c2a4); color: var(--accent); }
.icon.photos .glyph { background: linear-gradient(145deg, #e3edff, #b8d1f5); color: var(--accent-2); }
.icon.terminal .glyph { background: #151515; color: #9dd76b; font-family: var(--mono); }
.icon .label { font-size: 11.5px; color: var(--fg); text-shadow: 0 1px 0 rgba(255,255,255,0.55); }
.icon:hover .glyph { scale: 1.06; translate: 0 -1px; }
.icon svg { width: 26px; height: 26px; }

.win {
  position: absolute;
  background: var(--win-bg); border: 1px solid var(--win-border); border-radius: 12px;
  backdrop-filter: blur(24px) saturate(160%);
  box-shadow: 0 14px 44px rgba(30,30,40,0.2), 0 1px 0 rgba(255,255,255,0.6) inset;
  overflow: hidden; display: flex; flex-direction: column;
  transition: opacity 200ms ease, translate 240ms cubic-bezier(.2,.7,.2,1), scale 240ms cubic-bezier(.2,.7,.2,1);
}
.win.hide { opacity: 0; scale: 0.94; pointer-events: none; }
.win.mini { opacity: 0; scale: 0.3; translate: 0 60vh; pointer-events: none; }
.win .title { height: 34px; display: flex; align-items: center; gap: 0.5rem; padding: 0 0.75rem;
  background: rgba(255,255,255,0.4); border-bottom: 1px solid var(--win-border); cursor: grab; touch-action: none; }
.win .title:active { cursor: grabbing; }
.win .dots { display: flex; gap: 6px; margin-right: 0.75rem; }
.win .dots button {
  width: 12px; height: 12px; border-radius: 50%; border: 1px solid rgba(0,0,0,0.06);
  padding: 0; display: grid; place-items: center; font-size: 8px; color: transparent; cursor: pointer;
}
.win .dots:hover button { color: rgba(0,0,0,0.45); }
.win .dots button:nth-child(1) { background: #ff5f57; }
.win .dots button:nth-child(2) { background: #febc2e; }
.win .dots button:nth-child(3) { background: #28c840; }
.win .t { font-size: 12.5px; color: var(--fg-dim); font-weight: 500; flex: 1; text-align: center; margin-right: 60px; }
.win .body { padding: 1.25rem 1.5rem; overflow-y: auto; flex: 1; min-height: 0; }
.win .resize {
  position: absolute;
  z-index: 1;
  touch-action: none;
}
.win .resize.n  { top: 0;       left: 6px;   right: 6px;  height: 6px;  cursor: ns-resize; }
.win .resize.s  { bottom: 0;    left: 6px;   right: 6px;  height: 6px;  cursor: ns-resize; }
.win .resize.e  { right: 0;     top: 6px;    bottom: 6px; width: 6px;   cursor: ew-resize; }
.win .resize.w  { left: 0;      top: 6px;    bottom: 6px; width: 6px;   cursor: ew-resize; }
.win .resize.ne { top: 0;       right: 0;    width: 12px; height: 12px; cursor: nesw-resize; }
.win .resize.nw { top: 0;       left: 0;     width: 12px; height: 12px; cursor: nwse-resize; }
.win .resize.se { bottom: 0;    right: 0;    width: 12px; height: 12px; cursor: nwse-resize; }
.win .resize.sw { bottom: 0;    left: 0;     width: 12px; height: 12px; cursor: nesw-resize; }
@media (pointer: coarse) {
  .win .resize.n,
  .win .resize.s { height: 10px; }
  .win .resize.e,
  .win .resize.w { width: 10px; }
  .win .resize.ne,
  .win .resize.nw,
  .win .resize.se,
  .win .resize.sw { width: 18px; height: 18px; }
}

h1.n { font-size: 2.1rem; font-weight: 600; margin: 0 0 0.25rem; letter-spacing: -0.02em; }
.role { color: var(--fg-dim); font-family: var(--mono); font-size: 12px; }
.lede { font-size: 1rem; line-height: 1.5; margin: 1rem 0; max-width: 44ch; }
.row { display: grid; grid-template-columns: 90px 1fr; gap: 0.5rem; font-size: 13px; margin: 0.2rem 0; }
.row .k { font-family: var(--mono); color: var(--fg-dim); font-size: 12px; }

.project-card {
  display: grid; grid-template-columns: 1fr auto; padding: 0.75rem;
  border-radius: 8px; border: 1px solid var(--win-border);
  background: rgba(255,255,255,0.55); margin-bottom: 0.5rem;
  cursor: pointer; text-decoration: none; color: inherit;
}
.project-card:hover { background: rgba(255,255,255,0.9); border-color: var(--accent); }
.project-card .t { font-weight: 600; font-size: 14px; }
.project-card .d { font-size: 12px; color: var(--fg-dim); margin-top: 0.1rem; }
.project-card .url { align-self: center; font-family: var(--mono); font-size: 11px; color: var(--accent); }

.photo-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; }
.photo { aspect-ratio: 3/4; border-radius: 6px; background: #d0c2a8; border: 1px solid var(--win-border);
  position: relative; overflow: hidden; display: grid; place-items: end; padding: 0.5rem; }
.photo span { background: rgba(255,255,255,0.85); padding: 2px 6px; font-family: var(--mono); font-size: 10px; border-radius: 3px; position: relative; z-index: 1; }
.photo::before { content: ""; position: absolute; inset: 0; background: linear-gradient(135deg, var(--accent-2), transparent 65%); opacity: 0.2; }

.win.term { background: #151515; color: #d7e8cf; border-color: rgba(255,255,255,0.08); }
.win.term .title { background: #1d1d1d; border-color: rgba(255,255,255,0.08); color: #d7e8cf99; }
.win.term .body { font-family: var(--mono); font-size: 13px; padding: 1rem 1.15rem; line-height: 1.55; }
.win.term .g { color: #9dd76b } .win.term .y { color: #ffd56a } .win.term .b { color: #7cc4ff } .win.term .d { color: #798277 } .win.term .err { color: #ff8a73 }
.win.term .line { margin: 0.1rem 0; white-space: pre-wrap; word-break: break-word; }
.win.term form { display: flex; align-items: center; gap: 0.5rem; padding: 0.55rem 1.15rem; border-top: 1px solid rgba(255,255,255,0.06); background: #111; }
.win.term input { flex: 1; background: transparent; border: 0; outline: none; color: #d7e8cf; font: inherit; }
.win.term input:disabled { color: #798277; }
.caret { width: 0.5ch; height: 1em; background: #9dd76b; display: inline-block; animation: blink 1s steps(2) infinite; margin-left: -0.1ch; }
@keyframes blink { 50% { opacity: 0 } }

.dock {
  position: fixed; bottom: 10px; left: 50%; translate: -50% 0;
  display: flex; gap: 0.4rem; padding: 0.4rem;
  background: rgba(255,255,255,0.5); border: 1px solid var(--win-border);
  border-radius: 16px; backdrop-filter: blur(24px) saturate(160%);
  box-shadow: 0 8px 24px rgba(30,30,40,0.12); z-index: 50;
  transition: translate 200ms ease, opacity 200ms ease;
}
.dock.hide { translate: -50% 80px; opacity: 0; pointer-events: none; }
.dock .d {
  width: 46px; height: 46px; border-radius: 10px; display: grid; place-items: center;
  background: rgba(255,255,255,0.6); cursor: pointer; position: relative;
  transition: translate 140ms ease, scale 140ms ease;
  border: 1px solid rgba(0,0,0,0.06); color: inherit; text-decoration: none;
}
.dock .d:hover { translate: 0 -6px; scale: 1.08; }
.dock .d.term { background: #151515; color: #9dd76b; font-family: var(--mono); font-size: 16px; }
.dock .d.res { background: linear-gradient(145deg, #fff, #eeece3); color: var(--fg); }
.dock .d.prj { background: linear-gradient(145deg, #fdf3ef, #f7d8c9); color: var(--accent); }
.dock .d.pho { background: linear-gradient(145deg, #eaf3ff, #c9e0f7); color: var(--accent-2); }
.dock .d.mail { background: linear-gradient(145deg, #fff, #f0ece0); color: var(--accent-3); }
.dock .d.gh { background: #24292e; color: #fff; }
.dock .d svg { width: 22px; height: 22px; }
.dock .d::after {
  content: ""; position: absolute; bottom: -6px; left: 50%; translate: -50% 0;
  width: 4px; height: 4px; border-radius: 50%; background: var(--fg); opacity: 0; transition: opacity 140ms ease;
}
.dock .d.running::after { opacity: 0.6; }

body.z-in .win, body.z-in .dock, body.z-in .icons { scale: 1.08; }
body.z-out .win, body.z-out .dock, body.z-out .icons { scale: 0.92; }
.win, .dock, .icons { transition: scale 200ms ease; }

/* admin styles */
.admin { user-select: text; overflow: auto; background: #fafaf7; min-height: 100vh; color: #1a1a1f; font-family: var(--sans); }
.admin-shell { max-width: 1200px; margin: 0 auto; padding: 2rem 1.5rem; }
.admin-head { display: flex; justify-content: space-between; align-items: baseline; padding-bottom: 1rem; border-bottom: 1px solid #dfdbce; margin-bottom: 2rem; }
.admin-head h1 { font-family: var(--serif); font-weight: 400; font-size: 2rem; margin: 0; letter-spacing: -0.02em; }
.admin-head nav { display: flex; gap: 1.25rem; font-family: var(--mono); font-size: 12.5px; }
.admin-head nav a { color: #6a6a74; text-decoration: none; }
.admin-head nav a:hover, .admin-head nav a.active { color: var(--accent); }
.stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; margin-bottom: 2rem; }
.stat { background: white; border: 1px solid #dfdbce; border-radius: 10px; padding: 1rem 1.25rem; }
.stat .k { font-family: var(--mono); font-size: 11px; color: #6a6a74; text-transform: uppercase; letter-spacing: 0.08em; }
.stat .v { font-family: var(--serif); font-size: 2rem; margin-top: 0.25rem; line-height: 1; }
.stat .sub { font-size: 12px; color: #6a6a74; margin-top: 0.5rem; }
.admin table { width: 100%; border-collapse: collapse; background: white; border: 1px solid #dfdbce; border-radius: 10px; overflow: hidden; font-size: 13.5px; }
.admin th { text-align: left; padding: 0.7rem 1rem; background: #f5f2e8; border-bottom: 1px solid #dfdbce; font-family: var(--mono); font-size: 11px; color: #6a6a74; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 500; }
.admin td { padding: 0.65rem 1rem; border-bottom: 1px solid #eeece3; vertical-align: top; }
.admin tr:last-child td { border-bottom: 0; }
.admin tr:hover td { background: #fbf8f0; }
.admin td .mono { font-family: var(--mono); font-size: 12px; color: #6a6a74; }
.admin a { color: var(--accent); }
.login-box { max-width: 380px; margin: 6rem auto; background: white; border: 1px solid #dfdbce; border-radius: 12px; padding: 2rem; }
.login-box h1 { font-family: var(--serif); font-weight: 400; font-size: 1.7rem; margin: 0 0 1.25rem; }
.login-box label { display: block; font-family: var(--mono); font-size: 11px; color: #6a6a74; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 0.4rem; }
.login-box input { width: 100%; padding: 0.65rem 0.8rem; border: 1px solid #dfdbce; border-radius: 8px; font: inherit; font-size: 14px; outline: none; }
.login-box input:focus { border-color: var(--accent); }
.login-box button { width: 100%; padding: 0.75rem; background: var(--fg); color: white; border: 0; border-radius: 8px; font: inherit; font-weight: 500; font-size: 14px; cursor: pointer; margin-top: 1rem; }
.login-box button:hover { background: #000; }
.login-box .err { color: #c04437; font-size: 13px; margin-top: 0.75rem; }
.chat-view { background: white; border: 1px solid #dfdbce; border-radius: 10px; padding: 1.5rem; }
.chat-view .msg { margin: 0.5rem 0; padding: 0.75rem 1rem; border-radius: 10px; max-width: 70ch; }
.chat-view .msg.user { background: #eaf3ff; border: 1px solid #c9e0f7; }
.chat-view .msg.assistant { background: #f5f2e8; border: 1px solid #dfdbce; }
.chat-view .msg .role { font-family: var(--mono); font-size: 11px; color: #6a6a74; margin-bottom: 0.3rem; }
.chat-view .msg .content { white-space: pre-wrap; line-height: 1.55; }

@media (max-width: 768px) {
  /* Allow native scroll + selection on mobile (desktop OS feel doesn't translate). */
  html, body { user-select: text; }
  body { overflow: auto; }

  /* Keep menubar visible but collapse to brand + clock. Hide the menu buttons. */
  .menubar .menu { display: none; }
  .menubar .status-icon { display: none; }
  .menubar .brand { padding: 0 0.4rem; font-size: 12px; }
  .menubar .clock { font-size: 11px; }

  /* Hide the dock entirely — windows are fullscreen on mobile, dock has no role. */
  .dock { display: none; }

  /* Reflow desktop icons into a tappable grid under the menubar. */
  .icons {
    position: fixed;
    top: 36px;
    right: 0.5rem;
    left: 0.5rem;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 0.6rem;
    justify-items: center;
  }
  .icon { width: auto; }
  .icon .glyph { width: 48px; height: 48px; border-radius: 10px; }
  .icon .label { font-size: 11px; }

  /* Window body should allow text selection so users can copy resume / terminal output. */
  .win .body { user-select: text; -webkit-user-select: text; padding: 1rem 1.1rem; }
  .win .title { height: 38px; } /* slightly taller for touch tap targets */
  .win .dots button { width: 14px; height: 14px; } /* easier to tap close/min/max */

  /* Hide window resize handles entirely on mobile — windows are fullscreen by default
     and resize-on-touch is awkward at this size. Drag still works (title bar). */
  .win .resize { display: none; }
}
`.trim()
