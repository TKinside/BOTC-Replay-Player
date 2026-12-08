import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './layout/AppShell'
import { MotionProvider } from './components/MotionProvider'
import { MatchListPage } from './pages/MatchListPage'
import { MatchEditorPage } from './pages/MatchEditorPage'
import { SettingsPage } from './pages/SettingsPage'

const StatsPage = lazy(() => import('./pages/StatsPage'))
const AdminPage = lazy(() => import('./pages/AdminPage'))

/** Support GitHub Pages project sites via Vite `base`. */
const basename = (import.meta.env.BASE_URL || '/').replace(/\/$/, '') || undefined

export function App() {
  return (
    <MotionProvider>
      <BrowserRouter basename={basename}>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<MatchListPage />} />
            <Route path="matches/:matchId" element={<MatchEditorPage />} />
            <Route
              path="stats"
              element={
                <Suspense
                  fallback={
                    <p className="py-12 text-center text-sm text-[var(--ink-muted)]">
                      正在加载统计中心…
                    </p>
                  }
                >
                  <StatsPage />
                </Suspense>
              }
            />
            <Route path="settings" element={<SettingsPage />} />
            <Route
              path="admin"
              element={
                <Suspense
                  fallback={
                    <p className="py-12 text-center text-sm text-[var(--ink-muted)]">
                      正在加载管理后台…
                    </p>
                  }
                >
                  <AdminPage />
                </Suspense>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </MotionProvider>
  )
}
