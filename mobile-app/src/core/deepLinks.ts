export type MobileDeepLinkTarget =
  | { kind: 'share'; slug: string }
  | { kind: 'profile'; handle: string };

const ALLOWED_WEB_HOSTS = new Set<string>([
  'botc-replayer.top',
  'www.botc-replayer.top',
  'botc-replay-player.vercel.app',
  'localhost',
  '127.0.0.1',
]);

const SAFE_SLUG_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SAFE_HANDLE_RE = /^[A-Za-z0-9_-]{1,32}$/;
const ENCODED_TRAVERSAL_OR_SEP_RE = /%(?:2e|2f|5c|00)/i;

function hasUnsafeRawChars(value: string): boolean {
  return (
    value.includes('..') ||
    value.includes('\\') ||
    value.includes('\0') ||
    ENCODED_TRAVERSAL_OR_SEP_RE.test(value)
  );
}

function validateSlug(raw: string): string | null {
  if (!raw || hasUnsafeRawChars(raw) || raw.includes('/') || raw.includes('%')) {
    return null;
  }
  return SAFE_SLUG_RE.test(raw) ? raw : null;
}

function validateHandle(raw: string): string | null {
  if (!raw || hasUnsafeRawChars(raw) || raw.includes('/') || raw.includes('%')) {
    return null;
  }
  return SAFE_HANDLE_RE.test(raw) ? raw.toLowerCase() : null;
}

function parseTargetFromSegments(
  segments: readonly string[],
): MobileDeepLinkTarget | null {
  if (segments.length !== 2) {
    return null;
  }
  const routeKind = segments[0]?.toLowerCase() ?? '';
  const rawParam = segments[1] ?? '';
  if (routeKind === 's') {
    const slug = validateSlug(rawParam);
    return slug ? { kind: 'share', slug } : null;
  }
  if (routeKind === 'u') {
    const handle = validateHandle(rawParam);
    return handle ? { kind: 'profile', handle } : null;
  }
  return null;
}

function parseTargetFromRawQuery(rawQuery: string): MobileDeepLinkTarget | null {
  const cleaned = rawQuery.startsWith('?') ? rawQuery.slice(1) : rawQuery;
  if (!cleaned) {
    return null;
  }

  let firstValidTarget: MobileDeepLinkTarget | null = null;

  for (const part of cleaned.split('&')) {
    if (!part) continue;
    const eqIndex = part.indexOf('=');
    const rawKey = eqIndex >= 0 ? part.slice(0, eqIndex) : part;
    const rawVal = eqIndex >= 0 ? part.slice(eqIndex + 1) : '';
    const key = rawKey.trim().toLowerCase();

    if (key === 'share') {
      if (hasUnsafeRawChars(rawVal)) return null;
      if (firstValidTarget === null && rawVal.length > 0) {
        const slug = validateSlug(rawVal);
        if (slug) {
          firstValidTarget = { kind: 'share', slug };
        }
      }
    } else if (key === 'handle') {
      if (hasUnsafeRawChars(rawVal)) return null;
      if (firstValidTarget === null && rawVal.length > 0) {
        const handle = validateHandle(rawVal);
        if (handle) {
          firstValidTarget = { kind: 'profile', handle };
        }
      }
    }
  }

  return firstValidTarget;
}

function stripHash(input: string): string {
  const hashIdx = input.indexOf('#');
  return hashIdx >= 0 ? input.slice(0, hashIdx) : input;
}

function splitPathAndQuery(input: string): { path: string; query: string } {
  const noHash = stripHash(input);
  const queryIdx = noHash.indexOf('?');
  if (queryIdx < 0) {
    return { path: noHash, query: '' };
  }
  return {
    path: noHash.slice(0, queryIdx),
    query: noHash.slice(queryIdx + 1),
  };
}

function splitCleanPathSegments(rawPath: string): string[] | null {
  if (hasUnsafeRawChars(rawPath)) {
    return null;
  }
  const withoutLeading = rawPath.replace(/^\/+/, '');
  const withoutTrailing = withoutLeading.replace(/\/+$/, '');
  if (!withoutTrailing) {
    return [];
  }
  const segments = withoutTrailing.split('/');
  if (segments.some((seg) => seg.length === 0)) {
    return null;
  }
  return segments;
}

/**
 * Parse a BOTC mobile deep link from universal links, custom `botcfolio://`
 * URIs, or web `?share=` / `?handle=` query strings.
 *
 * Strictly rejects path traversal (`..`, `%2e%2e`), embedded slashes,
 * unsupported schemes/hosts, and illegal parameter characters.
 */
export function parseMobileDeepLink(rawUrl: string): MobileDeepLinkTarget | null {
  if (typeof rawUrl !== 'string') {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }

  // Direct query-only string (e.g. `?share=abc123` or `?handle=laolin`)
  if (trimmed.startsWith('?')) {
    const { query } = splitPathAndQuery(trimmed);
    return parseTargetFromRawQuery(query);
  }

  // Relative web root query (e.g. `/?share=abc123` or `/s/abc123`)
  if (trimmed.startsWith('/')) {
    const { path, query } = splitPathAndQuery(trimmed);
    const segments = splitCleanPathSegments(path);
    if (segments === null) return null;
    if (segments.length > 0) {
      return parseTargetFromSegments(segments);
    }
    return parseTargetFromRawQuery(query);
  }

  // Custom native scheme: `botcfolio://s/<slug>`, `botcfolio://u/<handle>`, or `botcfolio://?share=...`
  const customSchemeMatch = /^botcfolio:\/\/(.*)$/i.exec(trimmed);
  if (customSchemeMatch) {
    const remainder = customSchemeMatch[1] ?? '';
    const { path, query } = splitPathAndQuery(remainder);
    const segments = splitCleanPathSegments(path);
    if (segments === null) return null;
    if (segments.length > 0) {
      return parseTargetFromSegments(segments);
    }
    return parseTargetFromRawQuery(query);
  }

  // Universal HTTP(S) links
  const httpMatch = /^(https?):\/\/([^/?#]+)(.*)$/i.exec(trimmed);
  if (!httpMatch) {
    return null;
  }

  const hostWithPort = httpMatch[2] ?? '';
  const remainder = httpMatch[3] ?? '';
  const hostname = hostWithPort.split(':')[0]?.toLowerCase() ?? '';
  if (!ALLOWED_WEB_HOSTS.has(hostname)) {
    return null;
  }

  const { path, query } = splitPathAndQuery(remainder);
  const segments = splitCleanPathSegments(path);
  if (segments === null) {
    return null;
  }

  if (segments.length > 0) {
    return parseTargetFromSegments(segments);
  }

  return parseTargetFromRawQuery(query);
}
