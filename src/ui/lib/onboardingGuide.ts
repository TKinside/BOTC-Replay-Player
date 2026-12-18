export const ONBOARDING_STORAGE_KEY = 'botc-replay-player:onboarding:v1'

export type EditorTourTab = 'table' | 'log' | 'replay' | 'export'

export interface EditorTourStepLink {
  url: string
  labelKey: string
}

export interface EditorTourStep {
  id: string
  tab: EditorTourTab
  titleKey: string
  bodyKey: string
  tipKey: string
  link?: EditorTourStepLink
  selectors: readonly string[]
}

export interface TourRect {
  left: number
  top: number
  width: number
  height: number
}

export interface TourViewport {
  width: number
  height: number
}

export interface TourCardPlacement {
  x: number
  y: number
  placement: 'bottom' | 'top' | 'right' | 'left' | 'center'
}

export const EDITOR_TOUR_STEPS: readonly EditorTourStep[] = [
  {
    id: 'script-import',
    tab: 'table',
    titleKey: 'editor:tour.steps.scriptImport.title',
    bodyKey: 'editor:tour.steps.scriptImport.body',
    tipKey: 'editor:tour.steps.scriptImport.tip',
    selectors: ['[data-testid="table-script-menu-trigger"]'],
  },
  {
    id: 'grimoire-import',
    tab: 'table',
    titleKey: 'editor:tour.steps.grimoireImport.title',
    bodyKey: 'editor:tour.steps.grimoireImport.body',
    tipKey: 'editor:tour.steps.grimoireImport.tip',
    link: {
      url: 'https://botcgrimoire.top/',
      labelKey: 'editor:tour.steps.grimoireImport.linkLabel',
    },
    selectors: [
      '[data-testid="open-grimoire-import-btn"]',
      '[data-testid="table-script-menu-trigger"]',
    ],
  },
  {
    id: 'seating-setup',
    tab: 'table',
    titleKey: 'editor:tour.steps.seatingSetup.title',
    bodyKey: 'editor:tour.steps.seatingSetup.body',
    tipKey: 'editor:tour.steps.seatingSetup.tip',
    selectors: [
      '[data-testid="table-left-column"]',
      '[data-testid="table-right-card"]',
    ],
  },
  {
    id: 'log-night-guide',
    tab: 'log',
    titleKey: 'editor:tour.steps.logNightGuide.title',
    bodyKey: 'editor:tour.steps.logNightGuide.body',
    tipKey: 'editor:tour.steps.logNightGuide.tip',
    selectors: [
      '[data-testid="desktop-night-next-btn"]',
      '[data-testid="log-composer-toolbar"]',
    ],
  },
  {
    id: 'custom-quick-actions',
    tab: 'log',
    titleKey: 'editor:tour.steps.customQuickActions.title',
    bodyKey: 'editor:tour.steps.customQuickActions.body',
    tipKey: 'editor:tour.steps.customQuickActions.tip',
    selectors: [
      '[data-testid="desktop-record-btn"]',
      '[data-testid="log-composer-toolbar"]',
    ],
  },
  {
    id: 'log-shorthand',
    tab: 'log',
    titleKey: 'editor:tour.steps.logShorthand.title',
    bodyKey: 'editor:tour.steps.logShorthand.body',
    tipKey: 'editor:tour.steps.logShorthand.tip',
    selectors: [
      '[data-testid="desktop-shorthand-btn"]',
      '[data-testid="toolbar-advance-phase-btn"]',
      '[data-testid="log-composer-toolbar"]',
    ],
  },
  {
    id: 'replay-workbench',
    tab: 'replay',
    titleKey: 'editor:tour.steps.replayWorkbench.title',
    bodyKey: 'editor:tour.steps.replayWorkbench.body',
    tipKey: 'editor:tour.steps.replayWorkbench.tip',
    selectors: [
      '[data-testid="replay-control-row1"]',
      '[data-testid="replay-stage-card"]',
    ],
  },
  {
    id: 'export-and-backup',
    tab: 'export',
    titleKey: 'editor:tour.steps.exportAndBackup.title',
    bodyKey: 'editor:tour.steps.exportAndBackup.body',
    tipKey: 'editor:tour.steps.exportAndBackup.tip',
    selectors: [
      '[data-testid="export-match-style-bar"]',
      '[data-testid="export-preview-frame"]',
    ],
  },
]

function clamp(val: number, min: number, max: number): number {
  if (max <= min) return min
  return Math.min(max, Math.max(min, val))
}

/** Read whether the user dismissed or completed the workspace tour prompt. */
export function isEditorTourDismissed(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === 'dismissed'
  } catch {
    return false
  }
}

/** Persist dismissal/completion of the workspace tour prompt. */
export function markEditorTourDismissed(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, 'dismissed')
  } catch {
    // Ignore storage quota or private-mode security errors
  }
}

/** Clear saved onboarding dismissal state so prompts can reappear. */
export function resetEditorTourDismissed(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(ONBOARDING_STORAGE_KEY)
  } catch {
    // Ignore storage errors
  }
}

/**
 * Pure placement calculator for the floating spotlight tour card.
 * Prefers bottom → top → right → left relative to targetRect, falling back cleanly
 * within viewport safe padding when the target fills most of the screen.
 */
export function computeTourCardPlacement(
  targetRect: TourRect | null,
  viewport: TourViewport,
  cardSize: { width: number; height: number },
  padding = 16,
): TourCardPlacement {
  const gap = 14
  const maxX = Math.max(padding, viewport.width - cardSize.width - padding)
  const maxY = Math.max(padding, viewport.height - cardSize.height - padding)
  const clampX = (x: number) => clamp(x, padding, maxX)
  const clampY = (y: number) => clamp(y, padding, maxY)

  if (!targetRect || targetRect.width <= 0 || targetRect.height <= 0) {
    return {
      x: clampX((viewport.width - cardSize.width) / 2),
      y: clampY((viewport.height - cardSize.height) / 2),
      placement: 'center',
    }
  }

  const centerX = targetRect.left + targetRect.width / 2 - cardSize.width / 2
  const centerY = targetRect.top + targetRect.height / 2 - cardSize.height / 2

  const spaceBelow = viewport.height - (targetRect.top + targetRect.height) - padding - gap
  if (spaceBelow >= cardSize.height) {
    return {
      x: clampX(centerX),
      y: clampY(targetRect.top + targetRect.height + gap),
      placement: 'bottom',
    }
  }

  const spaceAbove = targetRect.top - padding - gap
  if (spaceAbove >= cardSize.height) {
    return {
      x: clampX(centerX),
      y: clampY(targetRect.top - gap - cardSize.height),
      placement: 'top',
    }
  }

  const spaceRight = viewport.width - (targetRect.left + targetRect.width) - padding - gap
  if (spaceRight >= cardSize.width) {
    return {
      x: clampX(targetRect.left + targetRect.width + gap),
      y: clampY(centerY),
      placement: 'right',
    }
  }

  const spaceLeft = targetRect.left - padding - gap
  if (spaceLeft >= cardSize.width) {
    return {
      x: clampX(targetRect.left - gap - cardSize.width),
      y: clampY(centerY),
      placement: 'left',
    }
  }

  return {
    x: clampX(viewport.width - cardSize.width - padding),
    y: clampY(viewport.height - cardSize.height - padding),
    placement: 'center',
  }
}
