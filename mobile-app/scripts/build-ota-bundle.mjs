import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VALID_PLATFORMS = new Set(['android', 'ios']);
const VALID_CHANNEL_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

const EXT_CONTENT_TYPE_MAP = Object.freeze({
  '.hbc': 'application/octet-stream',
  '.js': 'application/javascript',
  '.bundle': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
});

function hasControlChars(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Sanitize a relative POSIX path or COS prefix.
 * Blocks path traversal (`..`, `.`), leading/trailing slashes, backslashes,
 * NUL bytes, URL schemes, and ASCII control characters.
 */
export function sanitizeRelativePosixPath(raw, options = {}) {
  const { allowTrailingSlash = false } = options;
  if (typeof raw !== 'string') return null;
  let trimmed = raw.trim();
  if (allowTrailingSlash) {
    trimmed = trimmed.replace(/\/+$/, '');
  }
  if (!trimmed || trimmed.length > 512) return null;
  if (
    trimmed.startsWith('/') ||
    trimmed.endsWith('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0') ||
    trimmed.includes('://') ||
    hasControlChars(trimmed)
  ) {
    return null;
  }
  const segments = trimmed.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') return null;
  }
  return segments.join('/');
}

/**
 * Compute both Expo Updates Protocol v1 base64url SHA-256 (unpadded) and
 * standard lowercase hex SHA-256 digests for a file buffer.
 */
export function computeSha256Digests(buffer) {
  const hashHex = crypto.createHash('sha256').update(buffer).digest('hex');
  const hashBase64Url = crypto
    .createHash('sha256')
    .update(buffer)
    .digest('base64url');
  return {
    hex: hashHex,
    base64url: hashBase64Url,
  };
}

/**
 * Resolve MIME content type from file extension.
 */
export function resolveContentType(filePath, explicitExt = '') {
  const normalizedExt = normalizeFileExtension(filePath, explicitExt);
  return EXT_CONTENT_TYPE_MAP[normalizedExt] ?? 'application/octet-stream';
}

function normalizeFileExtension(filePath, explicitExt = '') {
  const cleanedExplicit =
    typeof explicitExt === 'string'
      ? explicitExt.trim().replace(/^\.+/, '').toLowerCase()
      : '';
  if (cleanedExplicit) {
    return `.${cleanedExplicit}`;
  }
  const extFromPath = path.posix.extname(filePath).toLowerCase();
  return extFromPath || '';
}

function ensureUploadRelativePathHasExtension(relPath, fileExtension) {
  if (!fileExtension) return relPath;
  const existingExt = path.posix.extname(relPath).toLowerCase();
  if (existingExt === fileExtension.toLowerCase()) {
    return relPath;
  }
  if (existingExt) {
    return relPath;
  }
  return `${relPath}${fileExtension}`;
}

function resolveFileInsideExportDir(resolvedExportDir, rawRelPath, label) {
  const safeRel = sanitizeRelativePosixPath(rawRelPath);
  if (!safeRel) {
    throw new Error(`Invalid ${label} path in metadata.json: ${String(rawRelPath)}`);
  }
  const absolutePath = path.resolve(resolvedExportDir, ...safeRel.split('/'));
  const relFromBase = path.relative(resolvedExportDir, absolutePath);
  if (
    !relFromBase ||
    relFromBase.startsWith('..') ||
    path.isAbsolute(relFromBase)
  ) {
    throw new Error(`Path traversal detected for ${label}: ${rawRelPath}`);
  }
  if (!fs.existsSync(absolutePath) || !fs.statSync(absolutePath).isFile()) {
    throw new Error(`Referenced ${label} file does not exist: ${absolutePath}`);
  }
  return { safeRel, absolutePath };
}

/**
 * Pure builder that reads an Expo `export` directory (`metadata.json` + bundle/assets)
 * and produces an Expo Updates Protocol v1 `manifest` and a sanitized `uploadPlan`.
 */
export function buildOtaManifestFromExport({
  exportDir,
  platform = 'android',
  runtimeVersion,
  bundleVersion,
  channel = 'stable',
  releaseNotes = '',
  cosPrefix,
  id,
  createdAt,
}) {
  if (typeof exportDir !== 'string' || !exportDir.trim()) {
    throw new Error('exportDir is required');
  }
  if (!VALID_PLATFORMS.has(platform)) {
    throw new Error(`Invalid platform "${platform}"; expected "android" or "ios"`);
  }
  const cleanChannel = typeof channel === 'string' ? channel.trim() : '';
  if (!VALID_CHANNEL_RE.test(cleanChannel)) {
    throw new Error(`Invalid channel "${channel}"`);
  }
  const cleanRuntimeVersion =
    typeof runtimeVersion === 'string' ? runtimeVersion.trim() : '';
  if (!cleanRuntimeVersion || cleanRuntimeVersion.length > 64) {
    throw new Error('runtimeVersion must be a non-empty string (1-64 chars)');
  }
  const cleanBundleVersion =
    typeof bundleVersion === 'string' && bundleVersion.trim()
      ? bundleVersion.trim()
      : `${cleanRuntimeVersion}+ota.1`;
  if (cleanBundleVersion.length > 64) {
    throw new Error('bundleVersion must be <= 64 chars');
  }
  const cleanReleaseNotes =
    typeof releaseNotes === 'string' ? releaseNotes.trim() : '';

  const safeCosPrefix = sanitizeRelativePosixPath(
    cosPrefix ??
      `app-ota/${platform}/${cleanChannel}/${cleanRuntimeVersion}/${cleanBundleVersion.replace(/[^a-zA-Z0-9._-]/g, '_')}`,
    { allowTrailingSlash: true },
  );
  if (!safeCosPrefix) {
    throw new Error(`Invalid cosPrefix "${String(cosPrefix)}"`);
  }

  const resolvedExportDir = path.resolve(exportDir);
  const metadataPath = path.join(resolvedExportDir, 'metadata.json');
  if (!fs.existsSync(metadataPath)) {
    throw new Error(`metadata.json not found in exportDir: ${resolvedExportDir}`);
  }

  let metadata;
  try {
    metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  } catch (err) {
    throw new Error(`Failed to parse metadata.json: ${err instanceof Error ? err.message : String(err)}`);
  }

  const platformMeta = metadata?.fileMetadata?.[platform];
  if (!platformMeta || typeof platformMeta !== 'object') {
    throw new Error(`metadata.json is missing fileMetadata.${platform}`);
  }
  if (typeof platformMeta.bundle !== 'string' || !platformMeta.bundle.trim()) {
    throw new Error(`metadata.json is missing fileMetadata.${platform}.bundle`);
  }

  const bundleRef = resolveFileInsideExportDir(
    resolvedExportDir,
    platformMeta.bundle,
    'launchAsset bundle',
  );
  const bundleBuffer = fs.readFileSync(bundleRef.absolutePath);
  const bundleDigests = computeSha256Digests(bundleBuffer);
  const bundleExt = normalizeFileExtension(bundleRef.safeRel) || '.bundle';
  const bundleRelativePath = sanitizeRelativePosixPath(
    ensureUploadRelativePathHasExtension(bundleRef.safeRel, bundleExt),
  );
  if (!bundleRelativePath) {
    throw new Error(`Invalid normalized launchAsset path: ${bundleRef.safeRel}`);
  }
  const bundleContentType = resolveContentType(bundleRelativePath, bundleExt);

  const launchAsset = {
    hash: bundleDigests.base64url,
    key: bundleDigests.hex,
    fileExtension: bundleExt,
    contentType: bundleContentType,
    url: bundleRelativePath,
  };

  const uploadFiles = [];
  const seenRelativePaths = new Set();

  const registerUploadFile = (entry) => {
    if (seenRelativePaths.has(entry.relativePath)) return;
    seenRelativePaths.add(entry.relativePath);
    uploadFiles.push(entry);
  };

  registerUploadFile({
    role: 'launchAsset',
    relativePath: bundleRelativePath,
    cosKey: `${safeCosPrefix}/${bundleRelativePath}`,
    absolutePath: bundleRef.absolutePath,
    contentType: bundleContentType,
    size: bundleBuffer.byteLength,
    sha256: bundleDigests.hex,
    hash: bundleDigests.base64url,
  });

  const rawAssets = Array.isArray(platformMeta.assets) ? platformMeta.assets : [];
  const manifestAssets = [];

  for (let i = 0; i < rawAssets.length; i += 1) {
    const rawAsset = rawAssets[i];
    if (!rawAsset || typeof rawAsset !== 'object' || typeof rawAsset.path !== 'string') {
      throw new Error(`Invalid asset entry at fileMetadata.${platform}.assets[${i}]`);
    }
    const assetRef = resolveFileInsideExportDir(
      resolvedExportDir,
      rawAsset.path,
      `assets[${i}]`,
    );
    const assetBuffer = fs.readFileSync(assetRef.absolutePath);
    const assetDigests = computeSha256Digests(assetBuffer);
    const assetExt = normalizeFileExtension(assetRef.safeRel, rawAsset.ext);
    const assetRelativePath = sanitizeRelativePosixPath(
      ensureUploadRelativePathHasExtension(assetRef.safeRel, assetExt),
    );
    if (!assetRelativePath) {
      throw new Error(`Invalid normalized asset path: ${assetRef.safeRel}`);
    }
    const assetContentType = resolveContentType(assetRelativePath, assetExt);

    const manifestAsset = {
      hash: assetDigests.base64url,
      key: assetDigests.hex,
      ...(assetExt ? { fileExtension: assetExt } : {}),
      contentType: assetContentType,
      url: assetRelativePath,
    };
    manifestAssets.push(manifestAsset);

    registerUploadFile({
      role: 'asset',
      relativePath: assetRelativePath,
      cosKey: `${safeCosPrefix}/${assetRelativePath}`,
      absolutePath: assetRef.absolutePath,
      contentType: assetContentType,
      size: assetBuffer.byteLength,
      sha256: assetDigests.hex,
      hash: assetDigests.base64url,
    });
  }

  const updateId =
    typeof id === 'string' && id.trim() ? id.trim() : crypto.randomUUID();
  const timestamp =
    typeof createdAt === 'string' && createdAt.trim()
      ? createdAt.trim()
      : new Date().toISOString();

  const manifest = {
    id: updateId,
    createdAt: timestamp,
    runtimeVersion: cleanRuntimeVersion,
    launchAsset,
    assets: manifestAssets,
    metadata: {
      bundleVersion: cleanBundleVersion,
      channel: cleanChannel,
      releaseNotes: cleanReleaseNotes,
    },
    extra: {},
  };

  const manifestSerialized = JSON.stringify(manifest, null, 2);
  const manifestSha256 = computeSha256Digests(
    Buffer.from(manifestSerialized, 'utf8'),
  ).hex;
  const totalBytes = uploadFiles.reduce((sum, item) => sum + item.size, 0);

  const uploadPlan = {
    platform,
    channel: cleanChannel,
    runtimeVersion: cleanRuntimeVersion,
    bundleVersion: cleanBundleVersion,
    cosPrefix: safeCosPrefix,
    updateId,
    sha256: bundleDigests.hex,
    manifestSha256,
    totalFiles: uploadFiles.length,
    totalBytes,
    files: uploadFiles,
  };

  return {
    manifest,
    uploadPlan,
    sha256: bundleDigests.hex,
    manifestSha256,
  };
}

function parseCliArgs(argv) {
  const args = {
    exportDir: '',
    outDir: '',
    platform: 'android',
    runtimeVersion: '',
    bundleVersion: '',
    channel: 'stable',
    releaseNotes: '',
    cosPrefix: '',
    runExport: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const readValue = (flagName) => {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        throw new Error(`Missing value for ${flagName}`);
      }
      i += 1;
      return next;
    };

    switch (token) {
      case '--export-dir':
        args.exportDir = readValue(token);
        break;
      case '--out-dir':
        args.outDir = readValue(token);
        break;
      case '--platform':
        args.platform = readValue(token);
        break;
      case '--runtime-version':
        args.runtimeVersion = readValue(token);
        break;
      case '--bundle-version':
        args.bundleVersion = readValue(token);
        break;
      case '--channel':
        args.channel = readValue(token);
        break;
      case '--release-notes':
        args.releaseNotes = readValue(token);
        break;
      case '--cos-prefix':
        args.cosPrefix = readValue(token);
        break;
      case '--run-export':
        args.runExport = true;
        break;
      case '--help':
      case '-h':
        args.help = true;
        break;
      default:
        throw new Error(`Unknown CLI argument: ${token}`);
    }
  }

  return args;
}

function printUsage() {
  console.log(
    [
      'Usage: node mobile-app/scripts/build-ota-bundle.mjs [options]',
      '',
      'Options:',
      '  --export-dir <dir>        Path to Expo export output directory (default: mobile-app/dist)',
      '  --out-dir <dir>           Output directory for manifest.json & upload-plan.json (default: mobile-app/dist-ota)',
      '  --platform <android|ios>  Target platform (default: android)',
      '  --runtime-version <ver>   Expo runtimeVersion (default: MOBILE_APP_VERSION_NAME or package.json version)',
      '  --bundle-version <ver>    Logical OTA bundleVersion (default: <runtimeVersion>+ota.<timestamp>)',
      '  --channel <name>          Release channel (default: stable)',
      '  --release-notes <text>    Release notes string (default: "")',
      '  --cos-prefix <prefix>     Relative COS prefix for uploaded files',
      '  --run-export              Run `npx expo export` into --export-dir before generating manifest',
      '  -h, --help                Show this help message',
    ].join('\n'),
  );
}

function readDefaultRuntimeVersion(mobileAppRoot) {
  const fromEnv = process.env.MOBILE_APP_VERSION_NAME?.trim();
  if (fromEnv) return fromEnv;
  const pkgPath = path.join(mobileAppRoot, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (typeof pkg.version === 'string' && pkg.version.trim()) {
        return pkg.version.trim();
      }
    } catch {
      // Fallback below
    }
  }
  return '1.0.0';
}

function runCli() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const mobileAppRoot = path.resolve(scriptDir, '..');
  const parsed = parseCliArgs(process.argv.slice(2));

  if (parsed.help) {
    printUsage();
    return;
  }

  const exportDir = parsed.exportDir
    ? path.resolve(parsed.exportDir)
    : path.join(mobileAppRoot, 'dist');
  const outDir = parsed.outDir
    ? path.resolve(parsed.outDir)
    : path.join(mobileAppRoot, 'dist-ota');
  const runtimeVersion =
    parsed.runtimeVersion || readDefaultRuntimeVersion(mobileAppRoot);
  const stamp = new Date()
    .toISOString()
    .replace(/[-:TZ.]/g, '')
    .slice(0, 14);
  const bundleVersion =
    parsed.bundleVersion || `${runtimeVersion}+ota.${stamp}`;

  if (parsed.runExport) {
    const npxBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    execFileSync(
      npxBin,
      ['expo', 'export', '--platform', parsed.platform, '--output-dir', exportDir],
      {
        cwd: mobileAppRoot,
        stdio: 'inherit',
        env: {
          ...process.env,
          MOBILE_APP_VERSION_NAME: runtimeVersion,
        },
      },
    );
  }

  const result = buildOtaManifestFromExport({
    exportDir,
    platform: parsed.platform,
    runtimeVersion,
    bundleVersion,
    channel: parsed.channel,
    releaseNotes: parsed.releaseNotes,
    cosPrefix: parsed.cosPrefix || undefined,
  });

  fs.mkdirSync(outDir, { recursive: true });
  const manifestPath = path.join(outDir, 'manifest.json');
  const uploadPlanPath = path.join(outDir, 'upload-plan.json');
  const summaryPath = path.join(outDir, 'summary.json');

  fs.writeFileSync(
    manifestPath,
    `${JSON.stringify(result.manifest, null, 2)}\n`,
    'utf8',
  );
  fs.writeFileSync(
    uploadPlanPath,
    `${JSON.stringify(result.uploadPlan, null, 2)}\n`,
    'utf8',
  );

  const summary = {
    platform: parsed.platform,
    channel: result.uploadPlan.channel,
    runtimeVersion: result.uploadPlan.runtimeVersion,
    bundleVersion: result.uploadPlan.bundleVersion,
    cosPrefix: result.uploadPlan.cosPrefix,
    updateId: result.manifest.id,
    sha256: result.sha256,
    manifestSha256: result.manifestSha256,
    totalFiles: result.uploadPlan.totalFiles,
    totalBytes: result.uploadPlan.totalBytes,
    manifestPath,
    uploadPlanPath,
  };
  fs.writeFileSync(
    summaryPath,
    `${JSON.stringify(summary, null, 2)}\n`,
    'utf8',
  );

  console.log(JSON.stringify(summary, null, 2));
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  try {
    runCli();
  } catch (err) {
    console.error(
      `[build-ota-bundle] ${err instanceof Error ? err.message : String(err)}`,
    );
    process.exit(1);
  }
}
