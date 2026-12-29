import { describe, expect, it, vi } from 'vitest';
import {
  officialRoleLibrary,
  type Match,
  type SavedCustomScript,
} from '../core/sharedEngine';
import {
  PREVIEW_ACTIVE_MATCH,
  PREVIEW_ARCHIVE_MATCHES,
} from '../data/previewFixtures';
import {
  MOBILE_BACKUP_SCHEMA,
  buildMobileBackupBundle,
  exportBackupJsonOnWeb,
  parseMobileBackupBundle,
} from './mobileBackup';

function makeSampleCustomScript(): SavedCustomScript {
  const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
  return {
    id: 'script-custom-1',
    name: '自制暗流变体',
    version: 'v1.0',
    pinned: true,
    createdAt: '2026-04-01T10:00:00.000Z',
    updatedAt: '2026-04-02T10:00:00.000Z',
    snapshot: {
      ...tb,
      id: 'script-custom-1',
      name: '自制暗流变体',
      origin: { kind: 'townsquare-json' },
    },
  };
}

describe('mobileBackup', () => {
  it('round-trips matches and customScripts faithfully with schema & exportedAt', () => {
    const matches = [PREVIEW_ACTIVE_MATCH, PREVIEW_ARCHIVE_MATCHES[0]!];
    const scripts = [makeSampleCustomScript()];
    const exportedAt = '2026-04-12T12:00:00.000Z';

    const jsonText = buildMobileBackupBundle(matches, scripts, exportedAt);
    const rawParsed = JSON.parse(jsonText) as Record<string, unknown>;
    expect(rawParsed.schema).toBe(MOBILE_BACKUP_SCHEMA);
    expect(rawParsed.exportedAt).toBe(exportedAt);

    const parsed = parseMobileBackupBundle(jsonText);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.exportedAt).toBe(exportedAt);
    expect(parsed.matches).toHaveLength(2);
    expect(parsed.matches[0]?.id).toBe(PREVIEW_ACTIVE_MATCH.id);
    expect(parsed.matches[1]?.id).toBe(PREVIEW_ARCHIVE_MATCHES[0]!.id);
    expect(parsed.customScripts).toHaveLength(1);
    expect(parsed.customScripts[0]?.id).toBe('script-custom-1');
  });

  it('never includes sessionToken or apiKey credentials in serialized or parsed backups', () => {
    const poisonedMatch: Match = {
      ...PREVIEW_ACTIVE_MATCH,
      meta: {
        ...(PREVIEW_ACTIVE_MATCH.meta ?? {}),
        sessionToken: 'redacted-session-placeholder-123',
        apiKey: 'redacted-vision-placeholder-456',
        nested: {
          sessionToken: 'nested-session-placeholder',
          apiKey: 'nested-key-placeholder',
          safeNote: 'keep-me',
        },
      },
    };

    const jsonText = buildMobileBackupBundle([poisonedMatch], [makeSampleCustomScript()]);
    expect(jsonText).not.toContain('sessionToken');
    expect(jsonText).not.toContain('redacted-session-placeholder-123');
    expect(jsonText).not.toContain('apiKey');
    expect(jsonText).not.toContain('redacted-vision-placeholder-456');
    expect(jsonText).toContain('keep-me');

    const manuallyInjected = JSON.stringify({
      schema: MOBILE_BACKUP_SCHEMA,
      exportedAt: '2026-04-12T12:00:00.000Z',
      sessionToken: 'top-secret',
      apiKey: 'top-key',
      matches: [poisonedMatch],
      customScripts: [makeSampleCustomScript()],
    });
    const parsed = parseMobileBackupBundle(manuallyInjected);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const meta = parsed.matches[0]?.meta as Record<string, unknown>;
    expect('sessionToken' in meta).toBe(false);
    expect('apiKey' in meta).toBe(false);
    expect((meta.nested as Record<string, unknown>).safeNote).toBe('keep-me');
    expect('sessionToken' in (meta.nested as Record<string, unknown>)).toBe(false);
    expect('apiKey' in (meta.nested as Record<string, unknown>)).toBe(false);
  });

  it('rejects invalid JSON, unsupported schema, missing arrays, and non-object entries', () => {
    expect(parseMobileBackupBundle('').ok).toBe(false);
    expect(parseMobileBackupBundle('{broken json').ok).toBe(false);
    expect(parseMobileBackupBundle('[]').ok).toBe(false);
    expect(
      parseMobileBackupBundle(
        JSON.stringify({
          schema: 'unknown-schema-v99',
          matches: [],
          customScripts: [],
        }),
      ).ok,
    ).toBe(false);
    expect(
      parseMobileBackupBundle(
        JSON.stringify({
          schema: MOBILE_BACKUP_SCHEMA,
          matches: [],
        }),
      ).ok,
    ).toBe(false);
    expect(
      parseMobileBackupBundle(
        JSON.stringify({
          schema: MOBILE_BACKUP_SCHEMA,
          matches: 'not-an-array',
          customScripts: [],
        }),
      ).ok,
    ).toBe(false);
    expect(
      parseMobileBackupBundle(
        JSON.stringify({
          schema: MOBILE_BACKUP_SCHEMA,
          matches: [null],
          customScripts: [],
        }),
      ).ok,
    ).toBe(false);
    expect(
      parseMobileBackupBundle(
        JSON.stringify({
          schema: MOBILE_BACKUP_SCHEMA,
          matches: [],
          customScripts: ['not-an-object'],
        }),
      ).ok,
    ).toBe(false);
    expect(
      parseMobileBackupBundle(
        JSON.stringify({
          schema: MOBILE_BACKUP_SCHEMA,
          matches: [{ id: 'broken-match-without-script' }],
          customScripts: [],
        }),
      ).ok,
    ).toBe(false);
  });

  it('blocks prototype pollution keys during parse', () => {
    const validBundle = buildMobileBackupBundle(
      [PREVIEW_ACTIVE_MATCH],
      [makeSampleCustomScript()],
      '2026-04-12T12:00:00.000Z',
    );
    const pollutedJson = validBundle.replace(
      `"schema": "${MOBILE_BACKUP_SCHEMA}",`,
      `"schema": "${MOBILE_BACKUP_SCHEMA}", "__proto__": { "polluted": true }, "constructor": { "prototype": { "polluted": true } },`,
    );

    const parsed = parseMobileBackupBundle(pollutedJson);
    expect(parsed.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    if (!parsed.ok) return;
    expect(Object.prototype.hasOwnProperty.call(parsed, '__proto__')).toBe(false);
  });

  it('returns false in non-Web environments and triggers Blob download + revokeObjectURL on Web', () => {
    // In Vitest Node environment, `document` is undefined.
    expect(exportBackupJsonOnWeb('backup.json', '{}')).toBe(false);

    const clickSpy = vi.fn();
    const appendChildSpy = vi.fn();
    const removeChildSpy = vi.fn();
    const fakeBody = {
      appendChild: appendChildSpy,
      removeChild: removeChildSpy,
    };
    const fakeAnchor: {
      href: string;
      download: string;
      style: { display: string };
      parentNode: unknown;
      click: () => void;
    } = {
      href: '',
      download: '',
      style: { display: '' },
      parentNode: fakeBody,
      click: clickSpy,
    };

    const createObjectUrlSpy = vi.fn(() => 'blob:mock-backup-url');
    const revokeObjectUrlSpy = vi.fn();

    vi.stubGlobal('document', {
      body: fakeBody,
      createElement: vi.fn(() => fakeAnchor),
    });
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = createObjectUrlSpy;
    URL.revokeObjectURL = revokeObjectUrlSpy;

    try {
      const ok = exportBackupJsonOnWeb('my-backup.json', '{"hello":"world"}');
      expect(ok).toBe(true);
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
      expect(fakeAnchor.href).toBe('blob:mock-backup-url');
      expect(fakeAnchor.download).toBe('my-backup.json');
      expect(appendChildSpy).toHaveBeenCalledWith(fakeAnchor);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(removeChildSpy).toHaveBeenCalledWith(fakeAnchor);
      expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-backup-url');
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
      vi.unstubAllGlobals();
    }
  });
});
