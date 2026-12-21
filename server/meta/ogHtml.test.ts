import { describe, expect, it } from 'vitest'
import {
  buildProfileOgMeta,
  buildShareOgMeta,
  escapeHtmlAttr,
  escapeHtmlText,
  injectOgMetaIntoHtml,
} from './ogHtml.ts'

const TEMPLATE = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="description" content="默认描述" />
    <title>说书人手札</title>
  </head>
  <body><div id="root"></div></body>
</html>`

describe('server/meta/ogHtml', () => {
  it('escapes HTML and attribute XSS payloads safely', () => {
    expect(escapeHtmlText('<script>alert(1)</script> & x')).toBe(
      '&lt;script&gt;alert(1)&lt;/script&gt; &amp; x',
    )
    expect(escapeHtmlAttr('" onmouseover="alert(1)\nnext')).toBe(
      '&quot; onmouseover=&quot;alert(1) next',
    )

    const meta = buildShareOgMeta({
      slug: 'abc1234567',
      kind: 'match',
      title: '"><script>alert(1)</script>',
      scriptName: '暗流涌动',
      scriptVersion: null,
      hasPasscode: false,
      authorDisplayName: '老说书人',
      playerCount: 10,
      winner: 'good',
    })
    const html = injectOgMetaIntoHtml(TEMPLATE, meta, 'https://botc-replayer.top')
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('property="og:url" content="https://botc-replayer.top/s/abc1234567"')
    expect(html).toContain('10人局')
    expect(html).toContain('善良获胜')
    expect(html).not.toContain('默认描述')
  })

  it('hides winner, player count, and author details for passcode-protected shares', () => {
    const meta = buildShareOgMeta({
      slug: 'locked1234',
      kind: 'match',
      title: '神秘局',
      scriptName: '梦殒春宵',
      scriptVersion: 'v2',
      hasPasscode: true,
      authorDisplayName: '保密说书人',
      playerCount: 12,
      winner: 'evil',
    })
    expect(meta.description).toContain('梦殒春宵 (v2)')
    expect(meta.description).toContain('访问口令')
    expect(meta.description).not.toContain('12人局')
    expect(meta.description).not.toContain('邪恶获胜')
    expect(meta.description).not.toContain('保密说书人')
  })

  it('returns template unchanged when meta is null (anti-enumeration)', () => {
    expect(injectOgMetaIntoHtml(TEMPLATE, null)).toBe(TEMPLATE)
  })

  it('builds profile OG metadata cleanly', () => {
    const meta = buildProfileOgMeta({
      handle: 'alice',
      displayName: '爱丽丝',
      bio: '每周六开桌',
      publicMatchCount: 8,
      publicScriptCount: 2,
    })
    const html = injectOgMetaIntoHtml(TEMPLATE, meta, 'https://botc-replayer.top')
    expect(html).toContain('<title>爱丽丝 (@alice)')
    expect(html).toContain('公开对局 8 场')
    expect(html).toContain('公开剧本 2 套')
    expect(html).toContain('property="og:type" content="profile"')
  })
})
