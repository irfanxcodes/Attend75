import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Colours measured from the page background (index.css body::before plus the
// fade behind BottomNav). If the background changes, re-measure and update these.
const PAGE_TOP = '#70546F'
const PAGE_BOTTOM = '#16122C'

const root = resolve(__dirname, '../..')
const manifest = JSON.parse(readFileSync(resolve(root, 'public/manifest.json'), 'utf8'))
const html = readFileSync(resolve(root, 'index.html'), 'utf8')

describe('phone system bars match the page', () => {
  it('colours the status bar like the top of the page', () => {
    expect(html).toContain(`<meta name="theme-color" content="${PAGE_TOP}" />`)
  })

  it('colours the launch screen and navigation bar like the bottom of the page', () => {
    expect(manifest.background_color).toBe(PAGE_BOTTOM)
    expect(manifest.theme_color).toBe(PAGE_BOTTOM)
  })

  it('keeps the dark splash boot on the home page', () => {
    expect(html).toContain("a75Theme.setAttribute('content', '#0A0A0A')")
  })
})
