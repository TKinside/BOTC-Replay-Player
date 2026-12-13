import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  DraftingEmptyEmblem,
  type DraftingEmptyVariant,
} from './DraftingEmptyEmblem'

describe('DraftingEmptyEmblem', () => {
  const variants: DraftingEmptyVariant[] = ['folio', 'lens', 'scroll', 'bell']

  it('renders 1px copperplate SVG markup for every empty-state variant', () => {
    for (const variant of variants) {
      const html = renderToStaticMarkup(
        createElement(DraftingEmptyEmblem, { variant }),
      )
      expect(html).toContain('<svg')
      expect(html).toContain('aria-hidden="true"')
      expect(html).toContain('pointer-events-none')
      expect(html).toContain(`data-testid="drafting-empty-${variant}"`)
    }
  })
})
