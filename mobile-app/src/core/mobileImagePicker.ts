import { Platform, type ImageURISource } from 'react-native';
import type { EventImageAttachment } from '@/domain';
import {
  DEFAULT_PRODUCTION_SERVER_BASE_URL,
  normalizeServerBaseUrl,
  uploadMediaViaPresign,
} from '../api/mobileApiClient';

export type SupportedImageMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface PickedImage {
  uri: string;
  mimeType: SupportedImageMimeType;
  width: number;
  height: number;
  byteSize: number;
  /** Pure base64 payload without `data:...;base64,` prefix (when available). */
  base64?: string;
  /** Ready-to-use `data:<mime>;base64,...` URI. */
  dataUrl: string;
  fileName?: string;
}

export interface PickImageOptions {
  maxDimension?: number;
  quality?: number;
  allowsEditing?: boolean;
  aspect?: [number, number];
}

export interface ImageUploadAuthContext {
  authenticated?: boolean;
  sessionToken?: string | null;
  serverBaseUrl: string;
  cosMediaConfigured?: boolean;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface UploadAvatarResult {
  ok: boolean;
  avatarUrl: string | null;
  usedMediaBytes?: number;
  quotaMediaBytes?: number;
  error?: string;
}

const DEFAULT_MAX_DIMENSION = 1280;
const DEFAULT_NATIVE_QUALITY = 0.78;
const DEFAULT_WEB_QUALITY = 0.82;
const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function normalizeMimeType(raw?: string | null): SupportedImageMimeType {
  const lower = (raw ?? '').trim().toLowerCase();
  if (lower === 'image/png') return 'image/png';
  if (lower === 'image/webp') return 'image/webp';
  return 'image/jpeg';
}

function estimateBase64Bytes(base64: string): number {
  const clean = base64.replace(/\s+/g, '');
  if (!clean) return 0;
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

/**
 * Decode a base64 string (or `data:...;base64,...` URI) into a `Uint8Array`.
 * Works across Hermes, React Native, Web browsers, and Node/Vitest without relying on Buffer.
 */
export function base64ToUint8Array(input: string): Uint8Array {
  const commaIdx = input.indexOf(',');
  const raw = commaIdx >= 0 && input.startsWith('data:') ? input.slice(commaIdx + 1) : input;
  const clean = raw.replace(/[^A-Za-z0-9+/=]/g, '');
  if (!clean) return new Uint8Array(0);

  if (typeof globalThis.atob === 'function') {
    const binary = globalThis.atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  const outLength = estimateBase64Bytes(clean);
  const out = new Uint8Array(outLength);
  let outIdx = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c1 = BASE64_ALPHABET.indexOf(clean[i] ?? '');
    const c2 = BASE64_ALPHABET.indexOf(clean[i + 1] ?? '');
    const c3 = clean[i + 2] === '=' ? -1 : BASE64_ALPHABET.indexOf(clean[i + 2] ?? '');
    const c4 = clean[i + 3] === '=' ? -1 : BASE64_ALPHABET.indexOf(clean[i + 3] ?? '');
    if (c1 < 0 || c2 < 0) break;
    const triple =
      (c1 << 18) |
      (c2 << 12) |
      ((c3 >= 0 ? c3 : 0) << 6) |
      (c4 >= 0 ? c4 : 0);
    if (outIdx < outLength) out[outIdx++] = (triple >> 16) & 0xff;
    if (c3 >= 0 && outIdx < outLength) out[outIdx++] = (triple >> 8) & 0xff;
    if (c4 >= 0 && outIdx < outLength) out[outIdx++] = triple & 0xff;
  }
  return out;
}

function stripDataUrlPrefix(dataUrl: string): {
  mimeType: SupportedImageMimeType;
  base64: string;
} {
  const match = /^data:([^;,]+);base64,(.*)$/i.exec(dataUrl.trim());
  if (match) {
    return {
      mimeType: normalizeMimeType(match[1]),
      base64: match[2] ?? '',
    };
  }
  return { mimeType: 'image/jpeg', base64: '' };
}

function generateLocalImageId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `img-${Date.now().toString(36)}-${rand}`;
}

/**
 * Resolve an avatar or event-image URI against the configured server base URL.
 * Leaves absolute HTTP(S), `data:`, `file:`, `content:`, and `blob:` URIs untouched.
 */
export function resolveImageUri(
  url: string | null | undefined,
  serverBaseUrl?: string | null,
): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^(?:https?:|data:|file:|content:|blob:)/i.test(trimmed)) {
    return trimmed;
  }
  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (serverBaseUrl === '') {
    return normalizedPath;
  }
  const base =
    typeof serverBaseUrl === 'string' && serverBaseUrl.trim().length > 0
      ? normalizeServerBaseUrl(serverBaseUrl)
      : DEFAULT_PRODUCTION_SERVER_BASE_URL;
  return `${base}${normalizedPath}`;
}

const ALREADY_PROXIED_RE = /^https?:\/\/[^/?#]+\/api\/image-proxy(?:[/?#]|$)/i;

/**
 * Build a server-signed COS `/api/image-proxy` fallback URI for external HTTP(S) images.
 * Returns `null` for non-HTTP(S) URIs or URLs already routed through `/api/image-proxy`.
 */
export function buildProxiedImageUri(
  url: string | null | undefined,
  serverBaseUrl?: string | null,
): string | null {
  if (typeof url !== 'string') return null;
  const cleanUrl = url.trim();
  if (!/^https?:\/\//i.test(cleanUrl)) return null;
  if (ALREADY_PROXIED_RE.test(cleanUrl)) return null;

  if (serverBaseUrl === '') {
    return `/api/image-proxy?url=${encodeURIComponent(cleanUrl)}`;
  }
  const cleanBase =
    typeof serverBaseUrl === 'string' && serverBaseUrl.trim().length > 0
      ? normalizeServerBaseUrl(serverBaseUrl)
      : DEFAULT_PRODUCTION_SERVER_BASE_URL;
  return `${cleanBase}/api/image-proxy?url=${encodeURIComponent(cleanUrl)}`;
}

/**
 * Build a React Native `<Image source={...} />` object.
 * Sends a `Referer` header matching the server origin on native platforms for HTTP(S) URLs
 * so referer-protected COS buckets allow direct loading before falling back to `/api/image-proxy`.
 */
export function buildImageSource(
  uri: string,
  serverBaseUrl?: string | null,
): ImageURISource {
  const cleanUri = uri.trim();
  if (Platform.OS === 'web' || !/^https?:\/\//i.test(cleanUri)) {
    return { uri: cleanUri };
  }
  const cleanBase =
    typeof serverBaseUrl === 'string' && serverBaseUrl.trim().length > 0
      ? normalizeServerBaseUrl(serverBaseUrl)
      : DEFAULT_PRODUCTION_SERVER_BASE_URL;
  return {
    uri: cleanUri,
    headers: {
      Referer: `${cleanBase}/`,
    },
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('无法读取图片数据'));
      }
    };
    reader.onerror = () => reject(new Error('读取图片文件失败'));
    reader.readAsDataURL(file);
  });
}

async function compressWebImageFile(
  file: File,
  maxDimension: number,
  quality: number,
): Promise<PickedImage | null> {
  const rawDataUrl = await readFileAsDataUrl(file);
  const fallbackMime = normalizeMimeType(file.type);
  const fallbackParsed = stripDataUrlPrefix(rawDataUrl);

  if (
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function' ||
    typeof Image === 'undefined'
  ) {
    const byteSize =
      fallbackParsed.base64.length > 0
        ? estimateBase64Bytes(fallbackParsed.base64)
        : file.size || 0;
    return {
      uri: rawDataUrl,
      mimeType: fallbackMime,
      width: 0,
      height: 0,
      byteSize,
      base64: fallbackParsed.base64 || undefined,
      dataUrl: rawDataUrl,
      fileName: file.name,
    };
  }

  return new Promise<PickedImage | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const origW = img.naturalWidth || img.width || 0;
      const origH = img.naturalHeight || img.height || 0;
      let targetW = origW;
      let targetH = origH;
      if (origW > 0 && origH > 0) {
        const largest = Math.max(origW, origH);
        if (largest > maxDimension) {
          const scale = maxDimension / largest;
          targetW = Math.max(1, Math.round(origW * scale));
          targetH = Math.max(1, Math.round(origH * scale));
        }
      }

      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, targetW || maxDimension);
        canvas.height = Math.max(1, targetH || maxDimension);
        const ctx = canvas.getContext('2d');
        if (!ctx || targetW <= 0 || targetH <= 0) {
          const byteSize =
            fallbackParsed.base64.length > 0
              ? estimateBase64Bytes(fallbackParsed.base64)
              : file.size || 0;
          resolve({
            uri: rawDataUrl,
            mimeType: fallbackMime,
            width: origW,
            height: origH,
            byteSize,
            base64: fallbackParsed.base64 || undefined,
            dataUrl: rawDataUrl,
            fileName: file.name,
          });
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const outDataUrl = canvas.toDataURL('image/jpeg', quality);
        const parsed = stripDataUrlPrefix(outDataUrl);
        resolve({
          uri: outDataUrl,
          mimeType: 'image/jpeg',
          width: targetW,
          height: targetH,
          byteSize: estimateBase64Bytes(parsed.base64),
          base64: parsed.base64,
          dataUrl: outDataUrl,
          fileName: file.name,
        });
      } catch {
        const byteSize =
          fallbackParsed.base64.length > 0
            ? estimateBase64Bytes(fallbackParsed.base64)
            : file.size || 0;
        resolve({
          uri: rawDataUrl,
          mimeType: fallbackMime,
          width: origW,
          height: origH,
          byteSize,
          base64: fallbackParsed.base64 || undefined,
          dataUrl: rawDataUrl,
          fileName: file.name,
        });
      }
    };
    img.onerror = () => {
      const byteSize =
        fallbackParsed.base64.length > 0
          ? estimateBase64Bytes(fallbackParsed.base64)
          : file.size || 0;
      resolve({
        uri: rawDataUrl,
        mimeType: fallbackMime,
        width: 0,
        height: 0,
        byteSize,
        base64: fallbackParsed.base64 || undefined,
        dataUrl: rawDataUrl,
        fileName: file.name,
      });
    };
    img.src = rawDataUrl;
  });
}

function pickWebImages(
  maxCount: number,
  opts?: PickImageOptions,
): Promise<PickedImage[]> {
  if (
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function'
  ) {
    return Promise.resolve([]);
  }

  const limit = Math.max(1, Math.floor(maxCount));
  const maxDimension = opts?.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const quality = opts?.quality ?? DEFAULT_WEB_QUALITY;

  return new Promise<PickedImage[]>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = limit > 1;
    input.style.display = 'none';

    let settled = false;
    let focusTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (focusTimer !== null) {
        clearTimeout(focusTimer);
        focusTimer = null;
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleWindowFocus);
      }
      if (input.parentNode) {
        input.parentNode.removeChild(input);
      }
    };

    const finish = (items: PickedImage[]) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(items);
    };

    const handleWindowFocus = () => {
      if (settled) return;
      focusTimer = setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish([]);
        }
      }, 350);
    };

    input.onchange = () => {
      const files = Array.from(input.files ?? []).slice(0, limit);
      if (files.length === 0) {
        finish([]);
        return;
      }
      void Promise.all(
        files.map((file) =>
          compressWebImageFile(file, maxDimension, quality).catch(() => null),
        ),
      ).then((results) => {
        finish(results.filter((item): item is PickedImage => item !== null));
      });
    };

    input.oncancel = () => {
      finish([]);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleWindowFocus, { once: true });
    }
    document.body?.appendChild(input);
    input.click();
  });
}

async function pickNativeImages(
  maxCount: number,
  opts?: PickImageOptions,
): Promise<PickedImage[]> {
  const limit = Math.max(1, Math.floor(maxCount));
  const ImagePicker = await import('expo-image-picker');

  if (typeof ImagePicker.requestMediaLibraryPermissionsAsync === 'function') {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      return [];
    }
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: opts?.quality ?? DEFAULT_NATIVE_QUALITY,
    base64: true,
    allowsMultipleSelection: limit > 1,
    selectionLimit: limit > 1 ? limit : 1,
    allowsEditing: limit === 1 ? Boolean(opts?.allowsEditing) : false,
    ...(opts?.aspect ? { aspect: opts.aspect } : {}),
  });

  if (result.canceled || !Array.isArray(result.assets) || result.assets.length === 0) {
    return [];
  }

  const picked: PickedImage[] = [];
  for (const asset of result.assets.slice(0, limit)) {
    const mimeType = normalizeMimeType(asset.mimeType);
    const rawBase64 =
      typeof asset.base64 === 'string' && asset.base64.trim().length > 0
        ? asset.base64.trim()
        : undefined;
    const dataUrl = rawBase64
      ? `data:${mimeType};base64,${rawBase64}`
      : asset.uri;
    const byteSize =
      typeof asset.fileSize === 'number' && asset.fileSize > 0
        ? Math.floor(asset.fileSize)
        : rawBase64
          ? estimateBase64Bytes(rawBase64)
          : 0;
    picked.push({
      uri: asset.uri,
      mimeType,
      width: typeof asset.width === 'number' && asset.width > 0 ? asset.width : 0,
      height: typeof asset.height === 'number' && asset.height > 0 ? asset.height : 0,
      byteSize,
      base64: rawBase64,
      dataUrl,
      fileName: asset.fileName ?? undefined,
    });
  }
  return picked;
}

/** Pick a single image from album (native) or file input (web). Returns null when cancelled. */
export async function pickSingleImage(
  opts?: PickImageOptions,
): Promise<PickedImage | null> {
  const list =
    Platform.OS === 'web'
      ? await pickWebImages(1, opts)
      : await pickNativeImages(1, opts);
  return list[0] ?? null;
}

/** Pick up to `maxCount` images from album (native) or file input (web). */
export async function pickMultipleImages(
  maxCount = 3,
  opts?: PickImageOptions,
): Promise<PickedImage[]> {
  const safeMax = Math.max(1, Math.min(12, Math.floor(maxCount)));
  return Platform.OS === 'web'
    ? pickWebImages(safeMax, opts)
    : pickNativeImages(safeMax, opts);
}

function extractBytesFromPickedImage(picked: PickedImage): Uint8Array | null {
  if (typeof picked.base64 === 'string' && picked.base64.length > 0) {
    return base64ToUint8Array(picked.base64);
  }
  if (picked.dataUrl.startsWith('data:')) {
    const parsed = stripDataUrlPrefix(picked.dataUrl);
    if (parsed.base64.length > 0) {
      return base64ToUint8Array(parsed.base64);
    }
  }
  return null;
}

async function resolveUploadPayload(
  picked: PickedImage,
  authContext?: ImageUploadAuthContext | null,
): Promise<{ data: Blob | Uint8Array; byteSize: number } | null> {
  const canUseNativeBlob =
    Platform.OS !== 'web' &&
    !authContext?.fetchImpl &&
    typeof picked.uri === 'string' &&
    /^(?:file|content):\/\//i.test(picked.uri.trim());

  if (canUseNativeBlob && typeof globalThis.fetch === 'function') {
    try {
      const localRes = await globalThis.fetch(picked.uri.trim());
      if (localRes.ok && typeof localRes.blob === 'function') {
        const blob = await localRes.blob();
        if (blob && blob.size > 0) {
          return { data: blob, byteSize: blob.size };
        }
      }
    } catch {
      // Fall back to base64 bytes when local URI blob loading is unavailable.
    }
  }

  const bytes = extractBytesFromPickedImage(picked);
  if (bytes && bytes.byteLength > 0) {
    return { data: bytes, byteSize: bytes.byteLength };
  }
  return null;
}

/**
 * Upload an event image attachment via COS presign/PUT/confirm when signed in and COS media
 * is enabled, falling back cleanly to the compressed inline `dataUrl` when offline or unconfigured.
 */
export async function uploadOrInlineEventImage(
  picked: PickedImage,
  authContext?: ImageUploadAuthContext | null,
  caption?: string,
): Promise<EventImageAttachment> {
  const cleanCaption =
    typeof caption === 'string' && caption.trim().length > 0
      ? caption.trim()
      : undefined;

  const canUpload =
    Boolean(authContext) &&
    authContext?.authenticated !== false &&
    typeof authContext?.sessionToken === 'string' &&
    authContext.sessionToken.trim().length > 0 &&
    authContext.cosMediaConfigured !== false;

  if (canUpload && authContext?.sessionToken) {
    const payload = await resolveUploadPayload(picked, authContext);
    if (payload && payload.byteSize > 0) {
      try {
        const confirmed = await uploadMediaViaPresign(
          authContext.serverBaseUrl,
          authContext.sessionToken,
          {
            kind: 'event_image',
            contentType: picked.mimeType,
            data: payload.data,
            byteSize: payload.byteSize,
          },
          {
            fetchImpl: authContext.fetchImpl,
            signal: authContext.signal,
            timeoutMs: authContext.timeoutMs,
          },
        );
        if (confirmed.publicUrl) {
          return {
            id: confirmed.asset.id || generateLocalImageId(),
            dataUrl: confirmed.publicUrl,
            width: picked.width,
            height: picked.height,
            ...(cleanCaption ? { caption: cleanCaption } : {}),
          };
        }
      } catch (err) {
        if (
          authContext.signal?.aborted ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          throw err;
        }
        // Offline, 503 media unconfigured, or quota exceeded: gracefully fall back to inline dataUrl.
      }
    }
  }

  return {
    id: generateLocalImageId(),
    dataUrl: picked.dataUrl,
    width: picked.width,
    height: picked.height,
    ...(cleanCaption ? { caption: cleanCaption } : {}),
  };
}

/** Upload a newly picked user avatar via COS presign -> PUT -> confirm. */
export async function uploadUserAvatar(
  picked: PickedImage,
  authContext: ImageUploadAuthContext,
): Promise<UploadAvatarResult> {
  const token = authContext.sessionToken?.trim() ?? '';
  if (!token || authContext.authenticated === false) {
    return {
      ok: false,
      avatarUrl: null,
      error: '请先登录云端账号后再上传头像',
    };
  }
  const payload = await resolveUploadPayload(picked, authContext);
  if (!payload || payload.byteSize <= 0) {
    return {
      ok: false,
      avatarUrl: null,
      error: '无法读取所选头像图片数据',
    };
  }
  try {
    const confirmed = await uploadMediaViaPresign(
      authContext.serverBaseUrl,
      token,
      {
        kind: 'avatar',
        contentType: picked.mimeType,
        data: payload.data,
        byteSize: payload.byteSize,
      },
      {
        fetchImpl: authContext.fetchImpl,
        signal: authContext.signal,
        timeoutMs: authContext.timeoutMs,
      },
    );
    return {
      ok: true,
      avatarUrl: confirmed.avatarUrl ?? confirmed.publicUrl,
      usedMediaBytes: confirmed.usedMediaBytes,
      quotaMediaBytes: confirmed.quotaMediaBytes,
    };
  } catch (err) {
    return {
      ok: false,
      avatarUrl: null,
      error:
        err instanceof Error && err.message.trim().length > 0
          ? err.message.trim()
          : '头像上传失败，请稍后重试',
    };
  }
}

export type { EventImageAttachment };
