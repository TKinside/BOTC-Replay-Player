import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { I18nextProvider, setI18n, useTranslation } from 'react-i18next'
import { i18n } from '@/i18n'

setI18n(i18n)
import { AppShell } from './layout/AppShell'
import { GrimoireSkeleton } from './components/GrimoireSkeleton'
import { MotionProvider } from './components/MotionProvider'
import { AuthProvider } from './hooks/useAuth'
import { CloudSyncProvider } from './hooks/useCloudSync'
import { MatchListPage } from './pages/MatchListPage'
import {
  loadMatchEditorPage,
  loadPublicMatchesPage,
  loadPublicScriptSharePage,
  loadReplayImportPage,
  loadScriptMakerPage,
  loadSettingsPage,
  loadStatsPage,
} from './lib/routePreload'

const MatchEditorPage = lazy(() =>
  loadMatchEditorPage().then((m) => ({ default: m.MatchEditorPage })),
)
const SettingsPage = lazy(() =>
  loadSettingsPage().then((m) => ({ default: m.SettingsPage })),
)
const StatsPage = lazy(loadStatsPage)
const AdminPage = lazy(() => import('./pages/AdminPage'))
const ReplayImportPage = lazy(loadReplayImportPage)
const ProfilePage = lazy(() => import('./pages/ProfilePage'))
const PublicMatchesPage = lazy(loadPublicMatchesPage)
const ScriptMakerPage = lazy(loadScriptMakerPage)
const PublicScriptSharePage = lazy(loadPublicScriptSharePage)
const SharePage = lazy(
  () => import('./pages/SharePage'),
)
const LegalPage = lazy(() => import('./pages/LegalPage'))
const MobileDownloadPage = lazy(() => import('./pages/MobileDownloadPage'))

/** Support GitHub Pages project sites via Vite `base`. */
const basename = (import.meta.env.BASE_URL || '/').replace(/\/$/, '') || undefined

function AppRoutes() {
  const { t } = useTranslation('common')
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<MatchListPage />} />
        <Route
          path="matches/:matchId"
          element={
            <Suspense
              fallback={
                <GrimoireSkeleton variant="panel" label={t('loading.generic')} />
              }
            >
              <MatchEditorPage />
            </Suspense>
          }
        />
        <Route
          path="import"
          element={
            <Suspense
              fallback={
                <GrimoireSkeleton variant="panel" label={t('loading.import')} />
              }
            >
              <ReplayImportPage />
            </Suspense>
          }
        />
        <Route
          path="public"
          element={
            <Suspense
              fallback={
                <GrimoireSkeleton variant="panel" label={t('loading.public')} />
              }
            >
              <PublicMatchesPage />
            </Suspense>
          }
        />
        <Route
          path="maker"
          element={
            <Suspense
              fallback={
                <GrimoireSkeleton variant="panel" label={t('loading.generic')} />
              }
            >
              <ScriptMakerPage />
            </Suspense>
          }
        />
        <Route
          path="maker/s/:slug"
          element={
            <Suspense
              fallback={
                <GrimoireSkeleton variant="panel" label={t('loading.share')} />
              }
            >
              <PublicScriptSharePage />
            </Suspense>
          }
        />
        <Route
          path="stats"
          element={
            <Suspense
              fallback={
                <GrimoireSkeleton variant="stats" label={t('loading.stats')} />
              }
            >
              <StatsPage />
            </Suspense>
          }
        />
        <Route
          path="stats/global"
          element={
            <Suspense
              fallback={
                <GrimoireSkeleton variant="stats" label={t('loading.stats')} />
              }
            >
              <StatsPage />
            </Suspense>
          }
        />
        <Route
          path="settings"
          element={
            <Suspense
              fallback={
                <GrimoireSkeleton variant="panel" label={t('loading.generic')} />
              }
            >
              <SettingsPage />
            </Suspense>
          }
        />
        <Route
          path="u/:handle"
          element={
            <Suspense
              fallback={
                <GrimoireSkeleton variant="panel" label={t('loading.profile')} />
              }
            >
              <ProfilePage />
            </Suspense>
          }
        />
        <Route
          path="s/:slug"
          element={
            <Suspense
              fallback={
                <GrimoireSkeleton variant="panel" label={t('loading.share')} />
              }
            >
              <SharePage />
            </Suspense>
          }
        />
        <Route
          path="legal"
          element={
            <Suspense
              fallback={
                <GrimoireSkeleton variant="panel" label={t('loading.legal')} />
              }
            >
              <LegalPage />
            </Suspense>
          }
        />
        <Route
          path="download"
          element={
            <Suspense
              fallback={
                <GrimoireSkeleton variant="panel" label={t('loading.download')} />
              }
            >
              <MobileDownloadPage />
            </Suspense>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
      <Route
        path="admin/*"
        element={
          <Suspense
            fallback={
              <div className="flex min-h-screen items-center justify-center bg-[var(--bg-desk)] p-6">
                <div className="w-full max-w-2xl">
                  <GrimoireSkeleton variant="panel" label={t('loading.admin')} />
                </div>
              </div>
            }
          >
            <AdminPage />
          </Suspense>
        }
      />
    </Routes>
  )
}

export function App() {
  return (
    <I18nextProvider i18n={i18n}>
      <MotionProvider>
        <AuthProvider>
          <CloudSyncProvider>
            <BrowserRouter basename={basename}>
              <AppRoutes />
            </BrowserRouter>
          </CloudSyncProvider>
        </AuthProvider>
      </MotionProvider>
    </I18nextProvider>
  )
}
