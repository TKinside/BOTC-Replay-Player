import { describe, expect, it, vi } from 'vitest';
import { Platform } from 'react-native';
import {
  base64ToUint8Array,
  buildImageSource,
  buildProxiedImageUri,
  resolveImageUri,
  uploadOrInlineEventImage,
  uploadUserAvatar,
  type PickedImage,
} from './mobileImagePicker';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function makePickedImage(overrides: Partial<PickedImage> = {}): PickedImage {
  // Base64 for "hello-img"
  const base64 = 'aGVsbG8taW1n';
  return {
    uri: `data:image/jpeg;base64,${base64}`,
    mimeType: 'image/jpeg',
    width: 800,
    height: 600,
    byteSize: 9,
    base64,
    dataUrl: `data:image/jpeg;base64,${base64}`,
    fileName: 'photo.jpg',
    ...overrides,
  };
}

describe('mobileImagePicker', () => {
  it('resolves relative, absolute, and data/file image URIs cleanly', () => {
    expect(resolveImageUri(null, 'https://botc-replayer.top')).toBeNull();
    expect(resolveImageUri('   ', 'https://botc-replayer.top')).toBeNull();
    expect(
      resolveImageUri('https://cdn.example.com/a.jpg', 'https://botc-replayer.top'),
    ).toBe('https://cdn.example.com/a.jpg');
    expect(
      resolveImageUri('data:image/jpeg;base64,abc', 'https://botc-replayer.top'),
    ).toBe('data:image/jpeg;base64,abc');
    expect(
      resolveImageUri('/uploads/avatar.webp', 'https://botc-replayer.top/'),
    ).toBe('https://botc-replayer.top/uploads/avatar.webp');
    expect(resolveImageUri('uploads/avatar.webp', '')).toBe(
      '/uploads/avatar.webp',
    );
  });

  it('decodes base64 strings and data URLs into exact Uint8Array bytes', () => {
    const rawBytes = base64ToUint8Array('aGVsbG8=');
    expect(Array.from(rawBytes)).toEqual([104, 101, 108, 108, 111]);

    const fromDataUrl = base64ToUint8Array('data:image/png;base64,aGVsbG8=');
    expect(Array.from(fromDataUrl)).toEqual([104, 101, 108, 108, 111]);
  });

  it('uploads event image via COS presign -> PUT -> confirm when signed in and online', async () => {
    const calls: Array<{ url: string; method: string; contentType: string | null }> = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const headers = new Headers(init?.headers);
      calls.push({ url, method, contentType: headers.get('Content-Type') });

      if (url.endsWith('/api/media/presign')) {
        return jsonResponse(
          {
            assetId: 'asset-ev-1',
            cosKey: 'u1/event/asset-ev-1.jpg',
            putUrl: 'https://cos.example.com/upload/asset-ev-1.jpg?sign=1',
            publicUrl: 'https://cdn.example.com/u1/event/asset-ev-1.jpg',
            contentType: 'image/jpeg',
            expiresSec: 120,
          },
          201,
        );
      }
      if (url.startsWith('https://cos.example.com/upload/')) {
        expect(headers.get('Authorization')).toBeNull();
        return new Response(null, { status: 200 });
      }
      if (url.endsWith('/api/media/asset-ev-1/confirm')) {
        return jsonResponse({
          asset: {
            id: 'asset-ev-1',
            userId: 'u1',
            cosKey: 'u1/event/asset-ev-1.jpg',
            kind: 'event_image',
            mimeType: 'image/jpeg',
            byteSize: 9,
            status: 'confirmed',
            createdAt: '2026-12-30T00:00:00.000Z',
            confirmedAt: '2026-12-30T00:00:01.000Z',
            deletedAt: null,
          },
          publicUrl: 'https://cdn.example.com/u1/event/asset-ev-1.jpg',
          usedMediaBytes: 1024,
          quotaMediaBytes: 52428800,
          avatarUrl: null,
        });
      }
      return jsonResponse({ error: 'unexpected' }, 404);
    }) as unknown as typeof fetch;

    const picked = makePickedImage();
    const attachment = await uploadOrInlineEventImage(
      picked,
      {
        authenticated: true,
        sessionToken: 'tok_media',
        serverBaseUrl: 'https://botc-replayer.top',
        cosMediaConfigured: true,
        fetchImpl: mockFetch,
      },
      ' 首夜魔典截图 ',
    );

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'POST https://botc-replayer.top/api/media/presign',
      'PUT https://cos.example.com/upload/asset-ev-1.jpg?sign=1',
      'POST https://botc-replayer.top/api/media/asset-ev-1/confirm',
    ]);
    expect(attachment).toEqual({
      id: 'asset-ev-1',
      dataUrl: 'https://cdn.example.com/u1/event/asset-ev-1.jpg',
      width: 800,
      height: 600,
      caption: '首夜魔典截图',
    });
  });

  it('falls back cleanly to inline dataUrl when guest, offline, or COS returns 503', async () => {
    const picked = makePickedImage();

    // Guest mode (no token): does not call fetch
    const guestAttachment = await uploadOrInlineEventImage(picked, null, '本地备注');
    expect(guestAttachment.dataUrl).toBe(picked.dataUrl);
    expect(guestAttachment.caption).toBe('本地备注');
    expect(guestAttachment.id).toMatch(/^img-/);

    // COS 503 unconfigured: gracefully falls back to dataUrl
    const mockFetch503 = vi.fn(async () =>
      jsonResponse({ error: '云端图片存储未配置' }, 503),
    ) as unknown as typeof fetch;
    const fallbackAttachment = await uploadOrInlineEventImage(picked, {
      authenticated: true,
      sessionToken: 'tok_media',
      serverBaseUrl: 'https://botc-replayer.top',
      cosMediaConfigured: true,
      fetchImpl: mockFetch503,
    });
    expect(fallbackAttachment.dataUrl).toBe(picked.dataUrl);
    expect(fallbackAttachment.width).toBe(800);
    expect(fallbackAttachment.height).toBe(600);
  });

  it('uploads user avatar and surfaces errors cleanly when unauthenticated or failing', async () => {
    const picked = makePickedImage();

    const guestRes = await uploadUserAvatar(picked, {
      authenticated: false,
      sessionToken: null,
      serverBaseUrl: 'https://botc-replayer.top',
    });
    expect(guestRes.ok).toBe(false);
    expect(guestRes.avatarUrl).toBeNull();

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/media/presign')) {
        return jsonResponse(
          {
            assetId: 'asset-av-1',
            cosKey: 'u1/avatar/asset-av-1.jpg',
            putUrl: 'https://cos.example.com/upload/avatar.jpg',
            publicUrl: 'https://cdn.example.com/u1/avatar/asset-av-1.jpg',
            contentType: 'image/jpeg',
            expiresSec: 120,
          },
          201,
        );
      }
      if (url.startsWith('https://cos.example.com/upload/')) {
        return new Response(null, { status: 200 });
      }
      if (url.endsWith('/api/media/asset-av-1/confirm')) {
        return jsonResponse({
          asset: {
            id: 'asset-av-1',
            userId: 'u1',
            cosKey: 'u1/avatar/asset-av-1.jpg',
            kind: 'avatar',
            mimeType: 'image/jpeg',
            byteSize: 9,
            status: 'confirmed',
            createdAt: '2026-12-30T00:00:00.000Z',
            confirmedAt: '2026-12-30T00:00:01.000Z',
            deletedAt: null,
          },
          publicUrl: 'https://cdn.example.com/u1/avatar/asset-av-1.jpg',
          usedMediaBytes: 2048,
          quotaMediaBytes: 52428800,
          avatarUrl: 'https://cdn.example.com/u1/avatar/asset-av-1.jpg',
        });
      }
      return jsonResponse({ error: 'unexpected' }, 404);
    }) as unknown as typeof fetch;

    const okRes = await uploadUserAvatar(picked, {
      authenticated: true,
      sessionToken: 'tok_avatar',
      serverBaseUrl: 'https://botc-replayer.top',
      fetchImpl: mockFetch,
    });
    expect(okRes).toEqual({
      ok: true,
      avatarUrl: 'https://cdn.example.com/u1/avatar/asset-av-1.jpg',
      usedMediaBytes: 2048,
      quotaMediaBytes: 52428800,
    });
  });

  it('builds /api/image-proxy fallback URIs safely without double-proxying', () => {
    const raw = 'https://cos.example.com/u1/avatar/a.png?sign=x';
    expect(buildProxiedImageUri(raw, 'https://botc-replayer.top/')).toBe(
      `https://botc-replayer.top/api/image-proxy?url=${encodeURIComponent(raw)}`,
    );
    expect(buildProxiedImageUri(raw, '')).toBe(
      `/api/image-proxy?url=${encodeURIComponent(raw)}`,
    );
    expect(
      buildProxiedImageUri(
        `https://botc-replayer.top/api/image-proxy?url=${encodeURIComponent(raw)}`,
        'https://botc-replayer.top',
      ),
    ).toBeNull();
    expect(buildProxiedImageUri('data:image/png;base64,abc', 'https://botc-replayer.top')).toBeNull();
    expect(buildProxiedImageUri('/uploads/local.png', 'https://botc-replayer.top')).toBeNull();
    expect(buildProxiedImageUri(null, 'https://botc-replayer.top')).toBeNull();
  });

  it('builds image sources with Referer headers on native HTTP(S) URIs only', () => {
    const originalOs = Platform.OS;
    try {
      (Platform as { OS: string }).OS = 'web';
      expect(buildImageSource('https://cos.example.com/a.jpg', 'https://botc-replayer.top')).toEqual({
        uri: 'https://cos.example.com/a.jpg',
      });

      (Platform as { OS: string }).OS = 'android';
      expect(buildImageSource('https://cos.example.com/a.jpg', 'https://botc-replayer.top/')).toEqual({
        uri: 'https://cos.example.com/a.jpg',
        headers: {
          Referer: 'https://botc-replayer.top/',
        },
      });
      expect(buildImageSource('data:image/jpeg;base64,abc', 'https://botc-replayer.top')).toEqual({
        uri: 'data:image/jpeg;base64,abc',
      });
    } finally {
      (Platform as { OS: string }).OS = originalOs;
    }
  });

  it('resolves native file:// avatar payload via fetch().blob() when no custom fetchImpl is injected', async () => {
    const originalOs = Platform.OS;
    const originalFetch = globalThis.fetch;
    let putBody: unknown = null;
    let presignByteSize = 0;
    const mockBlob = new Blob([new Uint8Array([1, 2, 3, 4, 5])], {
      type: 'image/jpeg',
    });

    try {
      (Platform as { OS: string }).OS = 'android';
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === 'file:///data/user/0/app/cache/avatar.jpg') {
          return {
            ok: true,
            status: 200,
            blob: async () => mockBlob,
          } as unknown as Response;
        }
        if (url.endsWith('/api/media/presign')) {
          presignByteSize = (JSON.parse(String(init?.body)) as { byteSize: number }).byteSize;
          return jsonResponse({
            assetId: 'asset-native-blob',
            cosKey: 'u1/avatar/native.jpg',
            putUrl: 'https://cos.example.com/native.jpg',
            publicUrl: 'https://cdn.example.com/native.jpg',
            contentType: 'image/jpeg',
            expiresSec: 120,
          }, 201);
        }
        if (url === 'https://cos.example.com/native.jpg') {
          putBody = init?.body;
          return new Response(null, { status: 200 });
        }
        if (url.endsWith('/api/media/asset-native-blob/confirm')) {
          return jsonResponse({
            asset: { id: 'asset-native-blob' },
            publicUrl: 'https://cdn.example.com/native.jpg',
            usedMediaBytes: 5,
            quotaMediaBytes: 52428800,
            avatarUrl: 'https://cdn.example.com/native.jpg',
          });
        }
        return jsonResponse({ error: 'unexpected' }, 404);
      }) as unknown as typeof fetch;

      const res = await uploadUserAvatar(
        makePickedImage({
          uri: 'file:///data/user/0/app/cache/avatar.jpg',
          base64: undefined,
          dataUrl: 'file:///data/user/0/app/cache/avatar.jpg',
        }),
        {
          authenticated: true,
          sessionToken: 'tok-native',
          serverBaseUrl: 'https://botc-replayer.top',
        },
      );

      expect(res.ok).toBe(true);
      expect(presignByteSize).toBe(5);
      expect(putBody).toBe(mockBlob);
    } finally {
      (Platform as { OS: string }).OS = originalOs;
      globalThis.fetch = originalFetch;
    }
  });
});
