import type { Match, SavedCustomScript, ScriptSnapshot } from '../core/sharedEngine';

export const MOBILE_BACKUP_SCHEMA = 'botc-folio-mobile-backup-v1' as const;

export interface MobileBackupBundle {
  schema: typeof MOBILE_BACKUP_SCHEMA;
  exportedAt: string;
  matches: Match[];
  customScripts: SavedCustomScript[];
}

export type ParseMobileBackupResult =
  | {
      ok: true;
      matches: Match[];
      customScripts: SavedCustomScript[];
      exportedAt?: string;
    }
  | {
      ok: false;
      error: string;
    };

export interface ExportBackupResult {
  ok: boolean;
  method: 'web-download' | 'native-share' | 'unavailable' | 'error';
  message: string;
}

interface ExpoFileLike {
  uri: string;
  create?: (options?: { overwrite?: boolean; intermediates?: boolean }) => void;
  write: (content: string) => void;
}

interface ExpoFileSystemLike {
  File: new (parent: unknown, name: string) => ExpoFileLike;
  Paths: { cache: unknown };
}

interface ExpoSharingLike {
  isAvailableAsync: () => Promise<boolean>;
  shareAsync: (
    url: string,
    options?: {
      mimeType?: string;
      UTI?: string;
      dialogTitle?: string;
    },
  ) => Promise<void>;
}

export interface ExportBackupNativeDeps {
  fileSystem?: ExpoFileSystemLike;
  sharing?: ExpoSharingLike;
}

const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const FORBIDDEN_CREDENTIAL_KEYS_LOWER = new Set(['sessiontoken', 'apikey']);
const ASYNC_BACKUP_CHUNK_SIZE = 4;

function yieldBackupFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const timer = setTimeout(done, 16);
      requestAnimationFrame(() => {
        clearTimeout(timer);
        done();
      });
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isForbiddenKey(key: string): boolean {
  return (
    FORBIDDEN_PROTO_KEYS.has(key) ||
    FORBIDDEN_CREDENTIAL_KEYS_LOWER.has(key.toLowerCase())
  );
}

/**
 * Recursively clone JSON-safe values while stripping prototype-pollution keys
 * and credential fields (`sessionToken`, `apiKey`).
 */
function sanitizePlainValue(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizePlainValue(item));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>)) {
      if (isForbiddenKey(key)) continue;
      const entry = (value as Record<string, unknown>)[key];
      if (entry === undefined || typeof entry === 'function' || typeof entry === 'symbol') {
        continue;
      }
      out[key] = sanitizePlainValue(entry);
    }
    return out;
  }
  return undefined;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidScriptSnapshot(value: unknown): value is ScriptSnapshot {
  if (!isPlainRecord(value)) return false;
  if (!isNonEmptyString(value.id)) return false;
  if (typeof value.name !== 'string') return false;
  if (!Array.isArray(value.roles)) return false;
  return value.roles.every((role) => isPlainRecord(role) && isNonEmptyString(role.id));
}

function normalizeMatchEntry(
  raw: unknown,
  fallbackTimestamp: string,
): Match | null {
  if (!isPlainRecord(raw)) return null;
  if (!isNonEmptyString(raw.id)) return null;
  if (!isValidScriptSnapshot(raw.script)) return null;
  if (!Array.isArray(raw.players) || !raw.players.every(isPlainRecord)) {
    return null;
  }
  if (!Array.isArray(raw.phases) || !raw.phases.every(isPlainRecord)) {
    return null;
  }
  if (!Array.isArray(raw.events) || !raw.events.every(isPlainRecord)) {
    return null;
  }

  const sanitized = sanitizePlainValue(raw) as Record<string, unknown>;
  const rawSettings = isPlainRecord(sanitized.settings) ? sanitized.settings : {};
  const createdAt = isNonEmptyString(sanitized.createdAt)
    ? sanitized.createdAt.trim()
    : fallbackTimestamp;
  const updatedAt = isNonEmptyString(sanitized.updatedAt)
    ? sanitized.updatedAt.trim()
    : createdAt;

  return {
    ...(sanitized as unknown as Match),
    schemaVersion: 1,
    id: (sanitized.id as string).trim(),
    createdAt,
    updatedAt,
    settings: {
      showPrepPhase: rawSettings.showPrepPhase === true,
      showSeatNumbers: rawSettings.showSeatNumbers !== false,
      allowAliases: rawSettings.allowAliases === true,
    },
    perspective: 'storyteller-omniscient',
  };
}

function normalizeCustomScriptEntry(
  raw: unknown,
  fallbackTimestamp: string,
): SavedCustomScript | null {
  if (!isPlainRecord(raw)) return null;
  if (!isNonEmptyString(raw.id)) return null;
  if (!isNonEmptyString(raw.name)) return null;
  if (!isValidScriptSnapshot(raw.snapshot)) return null;

  const sanitized = sanitizePlainValue(raw) as Record<string, unknown>;
  const createdAt = isNonEmptyString(sanitized.createdAt)
    ? sanitized.createdAt.trim()
    : fallbackTimestamp;
  const updatedAt = isNonEmptyString(sanitized.updatedAt)
    ? sanitized.updatedAt.trim()
    : createdAt;

  return {
    ...(sanitized as unknown as SavedCustomScript),
    id: (sanitized.id as string).trim(),
    name: (sanitized.name as string).trim(),
    createdAt,
    updatedAt,
  };
}

/**
 * Serialize matches and custom scripts into a portable backup JSON bundle.
 * Strictly excludes authentication credentials (`sessionToken`) and AI keys (`apiKey`).
 */
export function buildMobileBackupBundle(
  matches: readonly Match[],
  customScripts: readonly SavedCustomScript[],
  exportedAt: string = new Date().toISOString(),
): string {
  const safeMatches = matches.map(
    (item) => sanitizePlainValue(item) as Match,
  );
  const safeScripts = customScripts.map(
    (item) => sanitizePlainValue(item) as SavedCustomScript,
  );

  const bundle: MobileBackupBundle = {
    schema: MOBILE_BACKUP_SCHEMA,
    exportedAt,
    matches: safeMatches,
    customScripts: safeScripts,
  };

  return JSON.stringify(bundle, null, 2);
}

export interface AsyncBackupOptions {
  chunkSize?: number;
}

/**
 * Time-sliced asynchronous variant of `buildMobileBackupBundle` that yields frames
 * every few items so exporting 100+ matches never blocks UI touch/rendering.
 */
export async function buildMobileBackupBundleAsync(
  matches: readonly Match[],
  customScripts: readonly SavedCustomScript[],
  exportedAt: string = new Date().toISOString(),
  options?: AsyncBackupOptions,
): Promise<string> {
  const chunkSize = Math.max(
    1,
    Math.floor(options?.chunkSize ?? ASYNC_BACKUP_CHUNK_SIZE),
  );
  const matchJsonParts: string[] = [];
  for (let i = 0; i < matches.length; i += 1) {
    const safeMatch = sanitizePlainValue(matches[i]) as Match;
    matchJsonParts.push(JSON.stringify(safeMatch));
    if ((i + 1) % chunkSize === 0 && i + 1 < matches.length) {
      await yieldBackupFrame();
    }
  }

  if (matches.length > 0 && customScripts.length > 0) {
    await yieldBackupFrame();
  }

  const scriptJsonParts: string[] = [];
  for (let i = 0; i < customScripts.length; i += 1) {
    const safeScript = sanitizePlainValue(
      customScripts[i],
    ) as SavedCustomScript;
    scriptJsonParts.push(JSON.stringify(safeScript));
    if ((i + 1) % chunkSize === 0 && i + 1 < customScripts.length) {
      await yieldBackupFrame();
    }
  }

  return `{\n  "schema": ${JSON.stringify(MOBILE_BACKUP_SCHEMA)},\n  "exportedAt": ${JSON.stringify(exportedAt)},\n  "matches": [${matchJsonParts.join(',')}],\n  "customScripts": [${scriptJsonParts.join(',')}]\n}`;
}

/**
 * Strictly validate and normalize a mobile backup JSON string while blocking
 * malformed payloads, non-object entries, prototype pollution, and credential fields.
 */
export function parseMobileBackupBundle(
  rawText: string,
): ParseMobileBackupResult {
  if (typeof rawText !== 'string') {
    return { ok: false, error: '备份内容必须是字符串' };
  }
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { ok: false, error: '备份内容为空' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed, (key, value: unknown) => {
      if (key && isForbiddenKey(key)) {
        return undefined;
      }
      return value;
    });
  } catch {
    return { ok: false, error: '备份文件不是合法的 JSON 格式' };
  }

  if (!isPlainRecord(parsed)) {
    return { ok: false, error: '备份文件根节点必须是 JSON 对象' };
  }

  if (parsed.schema !== MOBILE_BACKUP_SCHEMA) {
    return { ok: false, error: '不支持的备份文件格式或版本号' };
  }

  if (!Array.isArray(parsed.matches) || !Array.isArray(parsed.customScripts)) {
    return { ok: false, error: '备份文件缺少 matches 或 customScripts 数组' };
  }

  const exportedAt = isNonEmptyString(parsed.exportedAt)
    ? parsed.exportedAt.trim()
    : undefined;
  const fallbackTimestamp = exportedAt ?? new Date().toISOString();

  const matchesById = new Map<string, Match>();
  for (const item of parsed.matches) {
    if (!isPlainRecord(item)) {
      return { ok: false, error: 'matches 数组包含非对象条目' };
    }
    const normalized = normalizeMatchEntry(item, fallbackTimestamp);
    if (!normalized) {
      return { ok: false, error: 'matches 数组包含结构不完整的对局条目' };
    }
    matchesById.set(normalized.id, normalized);
  }

  const scriptsById = new Map<string, SavedCustomScript>();
  for (const item of parsed.customScripts) {
    if (!isPlainRecord(item)) {
      return { ok: false, error: 'customScripts 数组包含非对象条目' };
    }
    const normalized = normalizeCustomScriptEntry(item, fallbackTimestamp);
    if (!normalized) {
      return { ok: false, error: 'customScripts 数组包含结构不完整的剧本条目' };
    }
    scriptsById.set(normalized.id, normalized);
  }

  return {
    ok: true,
    matches: Array.from(matchesById.values()),
    customScripts: Array.from(scriptsById.values()),
    ...(exportedAt ? { exportedAt } : {}),
  };
}

/**
 * Time-sliced asynchronous variant of `parseMobileBackupBundle` that yields frames
 * every few items while validating and normalizing large backup bundles.
 */
export async function parseMobileBackupBundleAsync(
  rawText: string,
  options?: AsyncBackupOptions,
): Promise<ParseMobileBackupResult> {
  const chunkSize = Math.max(
    1,
    Math.floor(options?.chunkSize ?? ASYNC_BACKUP_CHUNK_SIZE),
  );
  if (typeof rawText !== 'string') {
    return { ok: false, error: '备份内容必须是字符串' };
  }
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { ok: false, error: '备份内容为空' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed, (key, value: unknown) => {
      if (key && isForbiddenKey(key)) {
        return undefined;
      }
      return value;
    });
  } catch {
    return { ok: false, error: '备份文件不是合法的 JSON 格式' };
  }

  if (!isPlainRecord(parsed)) {
    return { ok: false, error: '备份文件根节点必须是 JSON 对象' };
  }

  if (parsed.schema !== MOBILE_BACKUP_SCHEMA) {
    return { ok: false, error: '不支持的备份文件格式或版本号' };
  }

  if (!Array.isArray(parsed.matches) || !Array.isArray(parsed.customScripts)) {
    return { ok: false, error: '备份文件缺少 matches 或 customScripts 数组' };
  }

  const exportedAt = isNonEmptyString(parsed.exportedAt)
    ? parsed.exportedAt.trim()
    : undefined;
  const fallbackTimestamp = exportedAt ?? new Date().toISOString();

  if (parsed.matches.length > chunkSize) {
    await yieldBackupFrame();
  }

  const matchesById = new Map<string, Match>();
  for (let i = 0; i < parsed.matches.length; i += 1) {
    const item = parsed.matches[i];
    if (!isPlainRecord(item)) {
      return { ok: false, error: 'matches 数组包含非对象条目' };
    }
    const normalized = normalizeMatchEntry(item, fallbackTimestamp);
    if (!normalized) {
      return { ok: false, error: 'matches 数组包含结构不完整的对局条目' };
    }
    matchesById.set(normalized.id, normalized);
    if ((i + 1) % chunkSize === 0 && i + 1 < parsed.matches.length) {
      await yieldBackupFrame();
    }
  }

  if (parsed.matches.length > 0 && parsed.customScripts.length > 0) {
    await yieldBackupFrame();
  }

  const scriptsById = new Map<string, SavedCustomScript>();
  for (let i = 0; i < parsed.customScripts.length; i += 1) {
    const item = parsed.customScripts[i];
    if (!isPlainRecord(item)) {
      return { ok: false, error: 'customScripts 数组包含非对象条目' };
    }
    const normalized = normalizeCustomScriptEntry(item, fallbackTimestamp);
    if (!normalized) {
      return { ok: false, error: 'customScripts 数组包含结构不完整的剧本条目' };
    }
    scriptsById.set(normalized.id, normalized);
    if ((i + 1) % chunkSize === 0 && i + 1 < parsed.customScripts.length) {
      await yieldBackupFrame();
    }
  }

  return {
    ok: true,
    matches: Array.from(matchesById.values()),
    customScripts: Array.from(scriptsById.values()),
    ...(exportedAt ? { exportedAt } : {}),
  };
}

/**
 * Trigger a browser Blob download for the backup JSON on Web and immediately revoke the object URL.
 * Returns `false` in non-Web environments (iOS/Android native or Node).
 */
export function exportBackupJsonOnWeb(
  filename: string,
  jsonText: string,
): boolean {
  if (
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function' ||
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function' ||
    typeof URL.revokeObjectURL !== 'function'
  ) {
    return false;
  }

  const safeFilename = filename.trim() || 'botc-folio-mobile-backup.json';
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = safeFilename;
  if (anchor.style) {
    anchor.style.display = 'none';
  }

  const container = document.body;
  try {
    if (container && typeof container.appendChild === 'function') {
      container.appendChild(anchor);
    }
    anchor.click();
    return true;
  } catch {
    return false;
  } finally {
    if (
      container &&
      typeof container.removeChild === 'function' &&
      anchor.parentNode === container
    ) {
      container.removeChild(anchor);
    }
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Cross-platform backup export:
 * - On Web: triggers browser download via `exportBackupJsonOnWeb`.
 * - On Native: writes UTF-8 JSON to `expo-file-system` cache and opens `expo-sharing`.
 * Never fakes success when the environment or share sheet is unavailable.
 */
export async function exportBackupJson(
  filename: string,
  jsonText: string,
  nativeDeps?: ExportBackupNativeDeps,
): Promise<ExportBackupResult> {
  const safeFilename =
    (filename.trim() || 'botc-folio-mobile-backup.json').replace(/[\\/]/g, '_');

  if (typeof document !== 'undefined') {
    const ok = exportBackupJsonOnWeb(safeFilename, jsonText);
    if (ok) {
      return {
        ok: true,
        method: 'web-download',
        message: '已开始下载手札备份文件',
      };
    }
    return {
      ok: false,
      method: 'error',
      message: '当前浏览器无法触发备份文件下载',
    };
  }

  let fileSystemMod: ExpoFileSystemLike | null = null;
  let sharingMod: ExpoSharingLike | null = null;

  try {
    fileSystemMod =
      nativeDeps?.fileSystem ??
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require('expo-file-system') as ExpoFileSystemLike);
    sharingMod =
      nativeDeps?.sharing ??
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require('expo-sharing') as ExpoSharingLike);
  } catch {
    return {
      ok: false,
      method: 'unavailable',
      message: '当前设备环境暂不支持导出备份文件',
    };
  }

  if (
    !fileSystemMod ||
    typeof fileSystemMod.File !== 'function' ||
    !fileSystemMod.Paths ||
    fileSystemMod.Paths.cache === undefined ||
    !sharingMod ||
    typeof sharingMod.isAvailableAsync !== 'function' ||
    typeof sharingMod.shareAsync !== 'function'
  ) {
    return {
      ok: false,
      method: 'unavailable',
      message: '当前设备环境暂不支持导出备份文件',
    };
  }

  try {
    const targetFile = new fileSystemMod.File(
      fileSystemMod.Paths.cache,
      safeFilename,
    );
    if (typeof targetFile.create === 'function') {
      targetFile.create({ overwrite: true, intermediates: true });
    }
    targetFile.write(jsonText);

    const available = await sharingMod.isAvailableAsync();
    if (!available) {
      return {
        ok: false,
        method: 'unavailable',
        message: '当前设备不支持系统分享面板，无法导出备份文件',
      };
    }

    await sharingMod.shareAsync(targetFile.uri, {
      mimeType: 'application/json',
      UTI: 'public.json',
      dialogTitle: '导出手札备份',
    });

    return {
      ok: true,
      method: 'native-share',
      message: '已打开系统分享面板，可保存或发送备份文件',
    };
  } catch (err) {
    const detail =
      err instanceof Error && err.message.trim().length > 0
        ? err.message.trim()
        : '导出手札备份文件失败';
    return {
      ok: false,
      method: 'error',
      message: detail,
    };
  }
}
