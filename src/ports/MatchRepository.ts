import type { Match } from '@/domain'
import type { MatchSummary } from '@/lib/matchSummary'

/** Persistence port — UI must not talk to IndexedDB directly. */
export interface MatchRepository {
  listMatches(): Promise<Match[]>
  listMatchSummaries?(): Promise<MatchSummary[]>
  getMatch(id: string): Promise<Match | undefined>
  saveMatch(match: Match): Promise<void>
  deleteMatch(id: string): Promise<void>
}
