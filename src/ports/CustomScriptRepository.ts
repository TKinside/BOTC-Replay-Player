import type { SavedCustomScript } from '@/domain'

/** Persistence port for user-saved custom scripts. UI talks to CustomScriptService, not this directly. */
export interface CustomScriptRepository {
  listScripts(): Promise<SavedCustomScript[]>
  getScript(id: string): Promise<SavedCustomScript | undefined>
  saveScript(script: SavedCustomScript): Promise<void>
  deleteScript(id: string): Promise<void>
}
