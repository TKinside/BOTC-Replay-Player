export {
  TownsquareScriptAdapter,
  expandCompressedTownsquareRole,
  parseTownsquareScript,
  parseTownsquareScriptText,
  resolveCatalogRoleFallback,
  resolveScriptLogoUrl,
  type TownsquareScriptInput,
  type TownsquareParseOutcome,
  type TownsquareParseResult,
  type TownsquareParseError,
  type ParseTownsquareOptions,
} from './townsquareJson'

export { cleanRoleId, mapTeamToFaction } from './normalize'

export {
  OfficialRoleLibrary,
  officialRoleLibrary,
  type OfficialEdition,
  type OfficialEditionId,
  type OfficialEditionCategory,
} from './officialRoleLibrary'

export {
  TROUBLE_BREWING_ROLES,
  TROUBLE_BREWING_SCRIPT_IDS,
} from './officialRoles/troubleBrewing'

export {
  parseGrimoireStateJsonText,
  type ParsedGrimoireOpeningSeat,
  type GrimoireStateImportErrorCode,
  type GrimoireStateParseOutcome,
} from './grimoireStateImport'

export { TRAVELER_ROLES } from './officialRoles/travelers'
