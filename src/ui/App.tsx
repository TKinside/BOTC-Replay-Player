import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { I18nextProvider, setI18n, useTranslation } from 'react-i18next'
import { i18n } from '@/i18n'

setI18n(i18n)
import { AppShell } from './layout/AppShell'
import { MotionProvider } from './components/MotionProvider'
import { MatchListPage } from './pages/MatchListPage'
import { MatchEditorPage } from './pages/MatchEditorPage'
import { SettingsPage } from './pages/SettingsPage'

const StatsPage = lazy(() => import('./pages/StatsPage'))
const AdminPage = lazy(() => import('./pages/AdminPage'))

/** Support GitHub Pages project sites via Vite `base`. */
const basename = (import.meta.env.BASE_URL || '/').replace(/\/$/, '') || undefined

function AppRoutes() {
  const { t } = useTranslation('common')
  return (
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
                  {t('loading.stats')}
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
                  {t('loading.admin')}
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
  )
}

export function App() {
  return (
    <I18nextProvider i18n={i18n}>
      <MotionProvider>
        <BrowserRouter basename={basename}>
          <AppRoutes />
        </BrowserRouter>
      </MotionProvider>
    </I18nextProvider>
  )
}
