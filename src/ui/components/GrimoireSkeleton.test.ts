import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  GrimoireSkeleton,
  type GrimoireSkeletonVariant,
} from './GrimoireSkeleton'

describe('GrimoireSkeleton', () => {
  const cases: Array<{ variant: GrimoireSkeletonVariant; label: string }> = [
    { variant: 'home', label: '加载对局中…' },
    { variant: 'editor', label: '加载对局工作台…' },
    { variant: 'stats', label: 'Loading statistics…' },
    { variant: 'panel', label: 'Loading panel…' },
  ]

  it('renders accessible structural skeleton markup for every variant', () => {
    for (const item of cases) {
      const html = renderToStaticMarkup(
        createElement(GrimoireSkeleton, {
          variant: item.variant,
          label: item.label,
        }),
      )
      expect(html).toContain('role="status"')
      expect(html).toContain(`data-testid="grimoire-skeleton-${item.variant}"`)
      expect(html).toContain(`aria-label="${item.label}"`)
      expect(html).toContain(`<span class="sr-only">${item.label}</span>`)
      expect(html).toContain('grimoire-skeleton-bar')
      expect(html).toContain('data-testid="astrolabe-loader"')
      expect(html).toContain('<svg')
      expect(html).not.toMatch(/opacity:\s*0(?![.\d])/)
    }
  })
})
