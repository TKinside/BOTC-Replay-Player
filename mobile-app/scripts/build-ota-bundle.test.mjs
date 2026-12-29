import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildOtaManifestFromExport,
  computeSha256Digests,
  sanitizeRelativePosixPath,
} from './build-ota-bundle.mjs';

const SCRIPT_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  'build-ota-bundle.mjs',
);

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFileRecursive(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function buildMockExportFixture(exportDir) {
  const bundleBytes = Buffer.from('HERMES_BYTECODE_V96_MOCK_PAYLOAD_0123456789');
  const iconBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
  const fontBytes = Buffer.from('MOCK_TTF_FONT_DATA_CONSTRUCTIVIST');

  writeFileRecursive(
    path.join(exportDir, '_expo/static/js/android/index-abc123.hbc'),
    bundleBytes,
  );
  // Expo export often stores assets without extension on disk, supplying `ext` in metadata.json
  writeFileRecursive(path.join(exportDir, 'assets/9f8e7d6c5b4a'), iconBytes);
  writeFileRecursive(path.join(exportDir, 'assets/fonts/folio-serif.ttf'), fontBytes);

  const metadata = {
    version: 0,
    bundler: 'metro',
    fileMetadata: {
      android: {
        bundle: '_expo/static/js/android/index-abc123.hbc',
        assets: [
          { path: 'assets/9f8e7d6c5b4a', ext: 'png' },
          { path: 'assets/fonts/folio-serif.ttf', ext: 'ttf' },
        ],
      },
    },
  };
  writeFileRecursive(
    path.join(exportDir, 'metadata.json'),
    JSON.stringify(metadata, null, 2),
  );

  return { bundleBytes, iconBytes, fontBytes };
}

test('buildOtaManifestFromExport generates valid Expo Updates v1 manifest and upload-plan', () => {
  const tmpDir = createTempDir('botc-ota-test-');
  try {
    const exportDir = path.join(tmpDir, 'export');
    const { bundleBytes, iconBytes, fontBytes } = buildMockExportFixture(exportDir);

    const expectedBundleBase64Url = crypto
      .createHash('sha256')
      .update(bundleBytes)
      .digest('base64url');
    const expectedBundleHex = crypto
      .createHash('sha256')
      .update(bundleBytes)
      .digest('hex');
    const expectedIconBase64Url = crypto
      .createHash('sha256')
      .update(iconBytes)
      .digest('base64url');
    const expectedFontBase64Url = crypto
      .createHash('sha256')
      .update(fontBytes)
      .digest('base64url');

    const { manifest, uploadPlan, sha256, manifestSha256 } =
      buildOtaManifestFromExport({
        exportDir,
        platform: 'android',
        runtimeVersion: '1.2.0',
        bundleVersion: '1.2.0+ota.42',
        channel: 'stable',
        releaseNotes: '修复建构主义主题卡片间距',
        cosPrefix: 'app-ota/android/stable/1.2.0/b42/',
      });

    // Expo Updates Protocol v1 manifest contract
    assert.match(manifest.id, UUID_V4_RE);
    assert.ok(!Number.isNaN(Date.parse(manifest.createdAt)));
    assert.equal(manifest.runtimeVersion, '1.2.0');
    assert.deepEqual(manifest.metadata, {
      bundleVersion: '1.2.0+ota.42',
      channel: 'stable',
      releaseNotes: '修复建构主义主题卡片间距',
    });
    assert.deepEqual(manifest.extra, {});

    // Launch asset verification
    assert.equal(manifest.launchAsset.hash, expectedBundleBase64Url);
    assert.equal(manifest.launchAsset.key, expectedBundleHex);
    assert.equal(manifest.launchAsset.fileExtension, '.hbc');
    assert.equal(manifest.launchAsset.contentType, 'application/octet-stream');
    assert.equal(manifest.launchAsset.url, '_expo/static/js/android/index-abc123.hbc');
    assert.ok(!manifest.launchAsset.hash.includes('='));
    assert.ok(!manifest.launchAsset.hash.includes('+'));
    assert.ok(!manifest.launchAsset.hash.includes('/'));
    assert.equal(sha256, expectedBundleHex);
    assert.match(manifestSha256, /^[a-f0-9]{64}$/);

    // Assets verification (extensionless asset gets .png, existing .ttf is not duplicated)
    assert.equal(manifest.assets.length, 2);
    assert.equal(manifest.assets[0].hash, expectedIconBase64Url);
    assert.equal(manifest.assets[0].fileExtension, '.png');
    assert.equal(manifest.assets[0].contentType, 'image/png');
    assert.equal(manifest.assets[0].url, 'assets/9f8e7d6c5b4a.png');

    assert.equal(manifest.assets[1].hash, expectedFontBase64Url);
    assert.equal(manifest.assets[1].fileExtension, '.ttf');
    assert.equal(manifest.assets[1].contentType, 'font/ttf');
    assert.equal(manifest.assets[1].url, 'assets/fonts/folio-serif.ttf');

    // Upload plan verification
    assert.equal(uploadPlan.cosPrefix, 'app-ota/android/stable/1.2.0/b42');
    assert.equal(uploadPlan.totalFiles, 3);
    assert.equal(
      uploadPlan.totalBytes,
      bundleBytes.byteLength + iconBytes.byteLength + fontBytes.byteLength,
    );
    assert.equal(uploadPlan.files.length, 3);

    for (const file of uploadPlan.files) {
      assert.ok(!file.relativePath.includes('..'));
      assert.ok(!file.relativePath.startsWith('/'));
      assert.ok(!file.relativePath.includes('\\'));
      assert.ok(!file.cosKey.includes('..'));
      assert.equal(file.cosKey, `${uploadPlan.cosPrefix}/${file.relativePath}`);
      assert.ok(path.isAbsolute(file.absolutePath));
      assert.ok(fs.existsSync(file.absolutePath));
      assert.ok(file.contentType.length > 0);
      assert.match(file.sha256, /^[a-f0-9]{64}$/);
      assert.equal(
        file.hash,
        computeSha256Digests(fs.readFileSync(file.absolutePath)).base64url,
      );
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('buildOtaManifestFromExport blocks path traversal in cosPrefix and metadata.json', () => {
  const tmpDir = createTempDir('botc-ota-guard-');
  try {
    const exportDir = path.join(tmpDir, 'export');
    buildMockExportFixture(exportDir);

    assert.equal(sanitizeRelativePosixPath('../evil'), null);
    assert.equal(sanitizeRelativePosixPath('a/b/../c'), null);
    assert.equal(sanitizeRelativePosixPath('a\\b'), null);
    assert.equal(sanitizeRelativePosixPath('https://evil.example/x'), null);

    assert.throws(
      () =>
        buildOtaManifestFromExport({
          exportDir,
          platform: 'android',
          runtimeVersion: '1.0.0',
          bundleVersion: '1.0.0+ota.1',
          channel: 'stable',
          cosPrefix: 'app-ota/../escape',
        }),
      /Invalid cosPrefix/,
    );

    const maliciousDir = path.join(tmpDir, 'malicious-export');
    writeFileRecursive(path.join(tmpDir, 'secret.hbc'), 'SECRET');
    writeFileRecursive(
      path.join(maliciousDir, 'metadata.json'),
      JSON.stringify({
        fileMetadata: {
          android: {
            bundle: '../secret.hbc',
            assets: [],
          },
        },
      }),
    );

    assert.throws(
      () =>
        buildOtaManifestFromExport({
          exportDir: maliciousDir,
          platform: 'android',
          runtimeVersion: '1.0.0',
          bundleVersion: '1.0.0+ota.1',
          channel: 'stable',
          cosPrefix: 'app-ota/android/stable/1.0.0/b1',
        }),
      /Invalid launchAsset bundle path/,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CLI writes manifest.json, upload-plan.json, and summary.json cleanly', () => {
  const tmpDir = createTempDir('botc-ota-cli-');
  try {
    const exportDir = path.join(tmpDir, 'export');
    const outDir = path.join(tmpDir, 'out');
    buildMockExportFixture(exportDir);

    const stdout = execFileSync(
      process.execPath,
      [
        SCRIPT_PATH,
        '--export-dir',
        exportDir,
        '--out-dir',
        outDir,
        '--platform',
        'android',
        '--runtime-version',
        '1.3.0',
        '--bundle-version',
        '1.3.0+ota.7',
        '--channel',
        'beta',
        '--release-notes',
        'Beta OTA smoke',
        '--cos-prefix',
        'app-ota/android/beta/1.3.0/b7',
      ],
      { encoding: 'utf8' },
    );

    const printed = JSON.parse(stdout);
    const manifest = JSON.parse(
      fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'),
    );
    const uploadPlan = JSON.parse(
      fs.readFileSync(path.join(outDir, 'upload-plan.json'), 'utf8'),
    );
    const summary = JSON.parse(
      fs.readFileSync(path.join(outDir, 'summary.json'), 'utf8'),
    );

    assert.equal(printed.updateId, manifest.id);
    assert.equal(summary.sha256, uploadPlan.sha256);
    assert.equal(manifest.runtimeVersion, '1.3.0');
    assert.equal(manifest.metadata.bundleVersion, '1.3.0+ota.7');
    assert.equal(manifest.metadata.channel, 'beta');
    assert.equal(uploadPlan.cosPrefix, 'app-ota/android/beta/1.3.0/b7');
    assert.equal(uploadPlan.files.length, 3);
    for (const file of uploadPlan.files) {
      assert.ok(!file.relativePath.includes('..'));
      assert.ok(!file.cosKey.includes('..'));
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
