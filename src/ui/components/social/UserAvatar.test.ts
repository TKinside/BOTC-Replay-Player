import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { UserAvatar } from './UserAvatar'

describe('UserAvatar', () => {
  it('renders avatar image with strict-origin-when-cross-origin referrerPolicy', () => {
    const avatarUrl =
      'https://botc-media-1328798470.cos.ap-guangzhou.myqcloud.com/avatars/u1/a1.webp'
    const html = renderToStaticMarkup(
      createElement(UserAvatar, {
        avatarUrl,
        displayName: '甘竹豆豉鲮鱼',
        handle: 'tkinside',
        size: 'lg',
      }),
    )

    expect(html).toContain('<img')
    expect(html).toContain(`src="${avatarUrl}"`)
    expect(html).toContain('referrerPolicy="strict-origin-when-cross-origin"')
    expect(html).not.toContain('no-referrer')
  })

  it('falls back to monogram when avatarUrl is null or blank', () => {
    for (const url of [null, '   ']) {
      const html = renderToStaticMarkup(
        createElement(UserAvatar, {
          avatarUrl: url,
          displayName: '甘竹豆豉鲮鱼',
          handle: 'tkinside',
          size: 'lg',
        }),
      )

      expect(html).not.toContain('<img')
      expect(html).toContain('甘')
    }
  })
})
