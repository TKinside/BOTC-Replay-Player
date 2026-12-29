type ModuleLoader<T> = () => Promise<T>

function memoizeLoader<T>(loader: ModuleLoader<T>): ModuleLoader<T> {
  let cached: Promise<T> | null = null
  return () => {
    if (!cached) {
      cached = loader().catch((err) => {
        cached = null
        throw err
      })
    }
    return cached
  }
}

export const loadMatchEditorPage = memoizeLoader(() =>
  import('../pages/MatchEditorPage'),
)
export const loadSettingsPage = memoizeLoader(() =>
  import('../pages/SettingsPage'),
)
export const loadStatsPage = memoizeLoader(() => import('../pages/StatsPage'))
export const loadPublicMatchesPage = memoizeLoader(() =>
  import('../pages/PublicMatchesPage'),
)
export const loadReplayImportPage = memoizeLoader(() =>
  import('../pages/ReplayImportPage'),
)
export const loadScriptMakerPage = memoizeLoader(() =>
  import('../pages/ScriptMakerPage'),
)
export const loadPublicScriptSharePage = memoizeLoader(() =>
  import('../pages/PublicScriptSharePage'),
)

/**
 * Opportunistically preload a secondary route chunk (e.g. on link hover/focus).
 * Silently ignores failures so failed speculative prefetches never surface errors.
 */
export function preloadRoute(path: string): void {
  const clean = path.split(/[?#]/, 1)[0]?.replace(/^\/+/, '') ?? ''
  if (!clean) return

  let promise: Promise<unknown> | null = null
  if (clean.startsWith('matches/')) {
    promise = loadMatchEditorPage()
  } else if (clean === 'settings' || clean.startsWith('settings/')) {
    promise = loadSettingsPage()
  } else if (clean === 'stats' || clean.startsWith('stats/')) {
    promise = loadStatsPage()
  } else if (clean === 'public' || clean.startsWith('public/')) {
    promise = loadPublicMatchesPage()
  } else if (clean === 'import' || clean.startsWith('import/')) {
    promise = loadReplayImportPage()
  } else if (clean === 'maker') {
    promise = loadScriptMakerPage()
  } else if (clean.startsWith('maker/s/')) {
    promise = loadPublicScriptSharePage()
  }

  if (promise) {
    void promise.catch(() => {})
  }
}
