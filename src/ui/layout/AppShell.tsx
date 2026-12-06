import { Link, NavLink, Outlet } from 'react-router-dom'
import { WideMarginConstellations } from '../components/GrimoireOrnaments'

/**
 * Single-theme Storyteller's Vellum Grimoire shell:
 * Top Tarot frieze + clean parchment masthead + centered 1280px manuscript folio
 * flanked by subtle wide-screen celestial constellation wings.
 */
export function AppShell() {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip">
      <WideMarginConstellations />

      <div className="grimoire-frieze relative z-10 h-3.5 w-full shrink-0" aria-hidden="true" />

      <header className="relative z-10 border-b border-[var(--line)] bg-[var(--bg-elevated)]/92 backdrop-blur-xs">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <Link to="/" className="group flex flex-col touch-manipulation">
            <span className="font-manuscript text-[11px] tracking-[0.22em] text-[var(--ink-muted)] uppercase">
              BOTC Replay Player
            </span>
            <h1 className="font-manuscript text-xl font-semibold tracking-tight text-[var(--ink)] transition-colors group-hover:text-[var(--accent)] sm:text-2xl">
              《血染钟楼复盘器》
            </h1>
          </Link>

          <nav aria-label="主导航" className="flex items-center gap-1 sm:gap-3">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                `font-manuscript min-h-9 px-2.5 py-1.5 text-xs tracking-[0.1em] transition sm:text-sm ${
                  isActive
                    ? 'border-b-2 border-[var(--brass)] font-semibold text-[var(--accent)]'
                    : 'border-b-2 border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`
              }
            >
              对局列表
            </NavLink>
            <NavLink
              to="/stats"
              className={({ isActive }) =>
                `font-manuscript min-h-9 px-2.5 py-1.5 text-xs tracking-[0.1em] transition sm:text-sm ${
                  isActive
                    ? 'border-b-2 border-[var(--brass)] font-semibold text-[var(--accent)]'
                    : 'border-b-2 border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`
              }
            >
              对局统计
            </NavLink>
            <NavLink
              to="/settings"
              className={({ isActive }) =>
                `font-manuscript min-h-9 px-2.5 py-1.5 text-xs tracking-[0.1em] transition sm:text-sm ${
                  isActive
                    ? 'border-b-2 border-[var(--brass)] font-semibold text-[var(--accent)]'
                    : 'border-b-2 border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`
              }
            >
              设置
            </NavLink>
          </nav>

          <div className="text-right text-xs text-[var(--ink-muted)]">
            <span className="hidden sm:inline">本地存储 · IndexedDB 离线保存</span>
            <span className="sm:hidden">本地保存</span>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-5 sm:px-6 xl:border-x xl:border-[var(--line)]/45 xl:bg-[var(--bg-panel)]/35">
        <Outlet />
      </main>

      <footer className="relative z-10 border-t border-[var(--line)]/80 bg-[var(--bg-rail)]/70">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-3 text-xs text-[var(--ink-muted)] sm:px-6">
          <span className="font-manuscript">《血染钟楼复盘器》 · 说书人复盘工具</span>
          <span className="hidden sm:inline">本地存储 · IndexedDB 离线保存</span>
        </div>
      </footer>
    </div>
  )
}
