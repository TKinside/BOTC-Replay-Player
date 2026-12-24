import { describe, expect, it } from 'vitest'
import diskHtml from '../../../../deploy/maintenance.html?raw'
import { renderMaintenancePageHtml } from './renderMaintenancePage'

describe('renderMaintenancePage', () => {
  it('matches deploy/maintenance.html byte-for-byte (LF normalized)', () => {
    const disk = diskHtml.replace(/\r\n/g, '\n')
    const generated = renderMaintenancePageHtml().replace(/\r\n/g, '\n')
    expect(generated).toBe(disk)
  })

  it('is self-contained with reduced-motion support and only the health probe URL', () => {
    const html = renderMaintenancePageHtml()
    expect(html).toContain('mo-animated')
    expect(html).toContain('prefers-reduced-motion')
    expect(html).toContain("fetch('/api/health'")
    expect(html).not.toMatch(/src="\/(?!\/)/)
    expect(html).not.toMatch(/href="\/(?!\/)/)
    expect(html).not.toContain('https://')
    expect(html.replaceAll('http://www.w3.org/2000/svg', '')).not.toContain('http://')
  })
})
