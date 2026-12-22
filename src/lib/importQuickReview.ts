export type QuickReviewScope = 'unsaved' | 'warnings' | 'all'

export interface QuickReviewCandidate {
  id: string
  status: 'pending' | 'slicing' | 'recognizing' | 'ready' | 'error' | 'saved'
  hasDraft: boolean
  warningCount: number
  dirty?: boolean
}

export interface QuickReviewScopeCounts {
  unsaved: number
  warnings: number
  all: number
}

function matchesScope(item: QuickReviewCandidate, scope: QuickReviewScope): boolean {
  if (!item.hasDraft) return false
  if (scope === 'unsaved') {
    return item.status === 'ready' || (item.status === 'saved' && Boolean(item.dirty))
  }
  if (scope === 'warnings') {
    return item.warningCount > 0
  }
  return item.status === 'ready' || item.status === 'saved'
}

/** Count eligible items for each quick-review filter scope. */
export function getQuickReviewScopeCounts(
  items: readonly QuickReviewCandidate[],
): QuickReviewScopeCounts {
  let unsaved = 0
  let warnings = 0
  let all = 0
  for (const item of items) {
    if (!item.hasDraft) continue
    if (matchesScope(item, 'unsaved')) unsaved += 1
    if (matchesScope(item, 'warnings')) warnings += 1
    if (matchesScope(item, 'all')) all += 1
  }
  return { unsaved, warnings, all }
}

/** Return ordered item IDs matching the active quick-review scope. */
export function filterQuickReviewIds(
  items: readonly QuickReviewCandidate[],
  scope: QuickReviewScope,
): string[] {
  const ids: string[] = []
  for (const item of items) {
    if (matchesScope(item, scope)) ids.push(item.id)
  }
  return ids
}

/**
 * Resolve which item ID should become active after saving or removing `currentId`.
 * When `itemWillLeaveScope` is true, prefers the next item (or previous if at end).
 * When false, advances sequentially and returns `null` after the last item.
 */
export function resolveNextReviewId(
  idsBeforeAction: readonly string[],
  currentId: string,
  itemWillLeaveScope: boolean,
): string | null {
  const idx = idsBeforeAction.indexOf(currentId)
  if (idx < 0) return idsBeforeAction[0] ?? null
  if (itemWillLeaveScope) {
    if (idx + 1 < idsBeforeAction.length) return idsBeforeAction[idx + 1]!
    if (idx - 1 >= 0) return idsBeforeAction[idx - 1]!
    return null
  }
  return idx + 1 < idsBeforeAction.length ? idsBeforeAction[idx + 1]! : null
}
