import { describe, expect, it } from 'vitest'
import {
  detectImageMimeFromBytes,
  isPrivateOrReservedIp,
  normalizeAllowedImageMime,
  parseAndValidateProxyTargetUrl,
  PROXY_CHUNK_IDLE_TIMEOUT_MS,
  PROXY_CONNECT_TIMEOUT_MS,
  PROXY_STREAM_TIMEOUT_MS,
} from './imageProxy'

describe('imageProxy security validation', () => {
  it('allows valid public http and https URLs on standard web ports', () => {
    const httpsRes = parseAndValidateProxyTargetUrl(
      'https://clocktower-wiki.gstonegames.com/images/icon.png',
    )
    expect(httpsRes.ok).toBe(true)

    const httpRes = parseAndValidateProxyTargetUrl(
      'http://oss.gstonegames.com/roles/washerwoman.webp',
    )
    expect(httpRes.ok).toBe(true)

    expect(
      parseAndValidateProxyTargetUrl('https://cdn.example.com:8443/a.png').ok,
    ).toBe(true)
    expect(
      parseAndValidateProxyTargetUrl('http://cdn.example.com:8080/a.png').ok,
    ).toBe(true)
  })

  it('rejects non-http(s) schemes, credentials, and non-web ports', () => {
    expect(parseAndValidateProxyTargetUrl('file:///etc/passwd').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('javascript:alert(1)').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('data:image/png;base64,abc').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('https://user:pass@example.com/a.png').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('https://example.com:22/a.png').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('http://example.com:6379/a.png').ok).toBe(false)
  })

  it('blocks localhost, cloud metadata, and private/loopback IPs (IPv4 & IPv6)', () => {
    expect(parseAndValidateProxyTargetUrl('http://localhost/icon.png').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('http://127.0.0.1/icon.png').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('http://169.254.169.254/latest/meta-data/').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('http://metadata.google.internal/computeMetadata/v1/').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('http://10.0.0.5/secret.png').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('http://192.168.1.1/admin.png').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('http://[::1]/icon.png').ok).toBe(false)

    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('10.20.30.40')).toBe(true)
    expect(isPrivateOrReservedIp('172.16.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('192.168.0.10')).toBe(true)
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true)
    expect(isPrivateOrReservedIp('::1')).toBe(true)
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('::ffff:169.254.169.254')).toBe(true)
    expect(isPrivateOrReservedIp('fc00::1')).toBe(true)
    expect(isPrivateOrReservedIp('fe80::1')).toBe(true)

    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false)
    expect(isPrivateOrReservedIp('1.1.1.1')).toBe(false)
    expect(isPrivateOrReservedIp('2606:4700:4700::1111')).toBe(false)
  })

  it('validates allowed image MIME types and rejects HTML/JS', () => {
    expect(normalizeAllowedImageMime('image/png; charset=utf-8')).toBe('image/png')
    expect(normalizeAllowedImageMime('image/jpg')).toBe('image/jpeg')
    expect(normalizeAllowedImageMime('image/webp')).toBe('image/webp')
    expect(normalizeAllowedImageMime('image/svg+xml')).toBe('image/svg+xml')
    expect(normalizeAllowedImageMime('text/html')).toBeNull()
    expect(normalizeAllowedImageMime('application/javascript')).toBeNull()
    expect(normalizeAllowedImageMime(null)).toBeNull()
  })

  it('sniffs genuine image magic bytes and rejects HTML/JS/text payloads', () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
    const webpBytes = Buffer.from('RIFF1234WEBP', 'ascii')
    const gifBytes = Buffer.from('GIF89a\x01\x00', 'binary')
    const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8')
    const htmlBytes = Buffer.from('<!DOCTYPE html><html><body>403</body></html>', 'utf8')
    const htmlWithSvgBytes = Buffer.from('<html><body><svg></svg></body></html>', 'utf8')
    const jsBytes = Buffer.from('alert("xss")', 'utf8')

    expect(detectImageMimeFromBytes(pngBytes)).toBe('image/png')
    expect(detectImageMimeFromBytes(jpegBytes)).toBe('image/jpeg')
    expect(detectImageMimeFromBytes(webpBytes)).toBe('image/webp')
    expect(detectImageMimeFromBytes(gifBytes)).toBe('image/gif')
    expect(detectImageMimeFromBytes(svgBytes)).toBe('image/svg+xml')
    expect(detectImageMimeFromBytes(htmlBytes)).toBeNull()
    expect(detectImageMimeFromBytes(htmlWithSvgBytes)).toBeNull()
    expect(detectImageMimeFromBytes(jsBytes)).toBeNull()
  })

  it('keeps generous stream timeout budget above connect timeout for large script logos', () => {
    expect(PROXY_CONNECT_TIMEOUT_MS).toBeGreaterThanOrEqual(5000)
    expect(PROXY_STREAM_TIMEOUT_MS).toBeGreaterThanOrEqual(15000)
    expect(PROXY_STREAM_TIMEOUT_MS).toBeGreaterThan(PROXY_CONNECT_TIMEOUT_MS)
    expect(PROXY_CHUNK_IDLE_TIMEOUT_MS).toBeGreaterThanOrEqual(5000)
    expect(PROXY_CHUNK_IDLE_TIMEOUT_MS).toBeLessThanOrEqual(PROXY_STREAM_TIMEOUT_MS)
  })
})
