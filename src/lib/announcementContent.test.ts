import { describe, expect, it } from 'vitest'
import {
  extractPlainSummary,
  resolveAnnouncementLifecycle,
  sanitizeTiptapDoc,
} from './announcementContent'

describe('announcementContent allowlist & summary helpers', () => {
  it('filters out unknown nodes, unsafe marks, javascript links, and external images', () => {
    const raw = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: '合法标题' }],
        },
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: '不允许的 H1' }],
        },
        {
          type: 'rawHtml',
          content: [{ type: 'text', text: '<script>alert(1)</script>' }],
        },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: '危险链接文本',
              marks: [
                { type: 'bold' },
                { type: 'link', attrs: { href: 'javascript:alert(1)' } },
              ],
            },
            {
              type: 'text',
              text: '安全链接',
              marks: [
                { type: 'link', attrs: { href: 'https://botc.example.com' } },
              ],
            },
          ],
        },
        {
          type: 'image',
          attrs: { src: 'https://thirdparty.example/track.png' },
        },
        {
          type: 'image',
          attrs: {
            src: '/uploads/11111111-2222-3333-4444-555555555555.webp',
            alt: '配图',
          },
        },
      ],
    }

    const sanitized = sanitizeTiptapDoc(raw)
    expect(sanitized.content).toHaveLength(3)
    expect(sanitized.content?.[0]?.type).toBe('heading')
    expect(sanitized.content?.[1]?.content?.[0]).toEqual({
      type: 'text',
      text: '危险链接文本',
      marks: [{ type: 'bold' }],
    })
    expect(sanitized.content?.[1]?.content?.[1]).toEqual({
      type: 'text',
      text: '安全链接',
      marks: [{ type: 'link', attrs: { href: 'https://botc.example.com' } }],
    })
    expect(sanitized.content?.[2]).toEqual({
      type: 'image',
      attrs: {
        src: '/uploads/11111111-2222-3333-4444-555555555555.webp',
        alt: '配图',
      },
    })
  })

  it('extracts concise single-line plain summaries', () => {
    const summary = extractPlainSummary(
      {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: '系统将于今晚 23:00 升级维护，' }],
          },
          {
            type: 'paragraph',
            content: [{ type: 'text', text: '预计持续 15 分钟。' }],
          },
        ],
      },
      20,
    )
    expect(summary).toBe('系统将于今晚 23:00 升级维护…')
  })

  it('computes announcement lifecycle correctly', () => {
    const now = Date.parse('2026-12-07T12:00:00.000Z')
    expect(
      resolveAnnouncementLifecycle(
        { status: 'draft', startsAt: null, endsAt: null },
        now,
      ),
    ).toBe('draft')
    expect(
      resolveAnnouncementLifecycle(
        {
          status: 'published',
          startsAt: '2026-12-07T13:00:00.000Z',
          endsAt: null,
        },
        now,
      ),
    ).toBe('scheduled')
    expect(
      resolveAnnouncementLifecycle(
        {
          status: 'published',
          startsAt: '2026-12-07T10:00:00.000Z',
          endsAt: '2026-12-07T11:00:00.000Z',
        },
        now,
      ),
    ).toBe('expired')
    expect(
      resolveAnnouncementLifecycle(
        {
          status: 'published',
          startsAt: '2026-12-07T10:00:00.000Z',
          endsAt: '2026-12-07T14:00:00.000Z',
        },
        now,
      ),
    ).toBe('active')
  })
})
