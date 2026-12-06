const NUMBERED_PLAYER_RE = /^(\d+)号玩家$/

export const MAX_QUICK_ADD_BATCH = 20

/**
 * Generate default numbered player names (`1号玩家`, `2号玩家`, ...) starting
 * after the highest existing count or numbered player index so names never collide.
 */
export function generateNumberedPlayerNames(
  existingNames: readonly string[],
  count: number,
): string[] {
  const safeCount = Math.min(
    MAX_QUICK_ADD_BATCH,
    Math.max(0, Math.floor(Number.isFinite(count) ? count : 0)),
  )
  if (safeCount === 0) return []

  const used = new Set(existingNames.map((n) => n.trim()).filter(Boolean))
  let maxNumber = existingNames.length
  for (const name of used) {
    const m = NUMBERED_PLAYER_RE.exec(name)
    if (m) {
      const n = Number.parseInt(m[1]!, 10)
      if (Number.isFinite(n) && n > maxNumber) {
        maxNumber = n
      }
    }
  }

  const out: string[] = []
  let nextIndex = maxNumber + 1
  while (out.length < safeCount) {
    const candidate = `${nextIndex}号玩家`
    nextIndex += 1
    if (used.has(candidate)) continue
    used.add(candidate)
    out.push(candidate)
  }
  return out
}

export function nextNumberedPlayerName(existingNames: readonly string[]): string {
  return generateNumberedPlayerNames(existingNames, 1)[0] ?? '1号玩家'
}
