import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { TiptapDoc } from '@/lib/announcementContent'
import { TiptapJsonView } from './TiptapJsonView'

describe('TiptapJsonView allowlist renderer', () => {
  it('renders semantic HTML for allowed nodes and strips unsafe links, images, and unknown nodes', () => {
    const maliciousDoc = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: '更新说明' }],
        },
        {
          type: 'script',
          content: [{ type: 'text', text: 'alert(1)' }],
        },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: '点此',
              marks: [
                { type: 'bold' },
                { type: 'link', attrs: { href: 'javascript:alert(1)' } },
              ],
            },
            {
              type: 'text',
              text: '查看详情',
              marks: [{ type: 'link', attrs: { href: 'https://botc.example.com' } }],
            },
          ],
        },
        {
          type: 'image',
          attrs: { src: 'https://evil.example/a.png' },
        },
        {
          type: 'image',
          attrs: {
            src: '/uploads/11111111-2222-3333-4444-555555555555.png',
            alt: '合法图片',
          },
        },
      ],
    } as unknown as TiptapDoc

    const html = renderToStaticMarkup(
      createElement(TiptapJsonView, { doc: maliciousDoc }),
    )

    expect(html).toContain('<h2')
    expect(html).toContain('更新说明')
    expect(html).toContain('<strong')
    expect(html).toContain('href="https://botc.example.com"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain(
      'src="/uploads/11111111-2222-3333-4444-555555555555.png"',
    )
    expect(html).not.toContain('<script')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('evil.example')
  })
})
