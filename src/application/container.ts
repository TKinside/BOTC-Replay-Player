import {
  indexedDbCustomScriptRepository,
  indexedDbMatchRepository,
} from '@/adapters/persistence'
import { htmlLongImageExporter } from '@/adapters/export'
import { CustomScriptService } from './customScriptService'
import { MatchService } from './matchService'

let matchSingleton: MatchService | undefined
let customScriptSingleton: CustomScriptService | undefined

/** App-wide MatchService wired to IndexedDB + long-image exporter. */
export function getMatchService(): MatchService {
  if (!matchSingleton) {
    matchSingleton = new MatchService(
      indexedDbMatchRepository,
      htmlLongImageExporter,
    )
  }
  return matchSingleton
}

/** App-wide CustomScriptService wired to dedicated IndexedDB script repository. */
export function getCustomScriptService(): CustomScriptService {
  if (!customScriptSingleton) {
    customScriptSingleton = new CustomScriptService(
      indexedDbCustomScriptRepository,
    )
  }
  return customScriptSingleton
}
