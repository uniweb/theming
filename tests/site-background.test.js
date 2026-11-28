/**
 * The page behind the sections.
 *
 * Sections paint themselves — `[id^="section-"] { background-color: var(--section) }`
 * — and on a page whose sections run the full width, that covers the viewport.
 * It does not cover a layout with columns. A documentation shell paints its two
 * rails and its article and leaves the space between them unpainted, which fell
 * through to the browser's white in *both* schemes: a dark site showed a white
 * page around dark panels.
 *
 * So the page gets a background by default, and it is the same token the
 * sections use, which already flips with the visitor's scheme.
 */

import { describe, it, expect } from 'vitest'
import { buildTheme, processTheme } from '../src/index.js'

const cssFor = (yml) => buildTheme(yml).css

describe('site background', () => {
  it('defaults to the section token, so the page matches what sits on it', () => {
    expect(cssFor({})).toMatch(/body\s*{\s*background:\s*var\(--section\);?\s*}/)
  })

  it('follows the scheme, because the token does', () => {
    // Not asserting a colour — asserting that the page reads the same variable
    // the context classes redefine, which is what makes dark mode work.
    const css = cssFor({ colors: { primary: '#E35D25' }, appearance: { schemes: ['light', 'dark'] } })

    expect(css).toContain('background: var(--section)')
    expect(css).toMatch(/--section:/)
  })

  it('is replaced by an explicit background:', () => {
    const css = cssFor({ background: '#123456' })

    expect(css).toContain('background: #123456')
    expect(css).not.toContain('background: var(--section)')
  })

  it('accepts a non-colour background, which is why this stays the shorthand', () => {
    const css = cssFor({ background: 'linear-gradient(180deg, #fff, #eee)' })

    expect(css).toContain('background: linear-gradient(180deg, #fff, #eee)')
  })

  it('still paints sections — the page does not replace that', () => {
    const css = cssFor({})

    expect(css).toContain('[id^="section-"]')
    expect(css).toContain('background-color: var(--section)')
  })

  it("⭐ leaves a `background: 'self'` section unpainted: it paints what is behind its content (2026-11-06)", () => {
    const css = cssFor({})
    // The one rule painting a section's surface skips the wrapper the runtime marks.
    expect(css).toMatch(/\[id\^="section-"\]:not\(:where\(\[data-uw-background="self"\]\)\) \{\s*background-color: var\(--section\);/)
    expect(css.match(/background-color: var\(--section\)/g)).toHaveLength(1)
  })

  it("⭐ weighs (0,1,0), as before the exclusion: a foundation's own section rule still wins", () => {
    const css = cssFor({})
    // `:where()` adds nothing, so `.canvas-plain section` (0,1,1) beats it, as it always did. A plain
    // `:not([…])` weighs as its attribute, (0,2,0), and for part of 2026-11-06 painted those sections.
    const selector = css.match(/(\S+) \{\s*background-color: var\(--section\);/)[1]
    expect(selector).toBe('[id^="section-"]:not(:where([data-uw-background="self"]))')
  })
})

describe('the section a header lies over (2026-11-06)', () => {
  it('⭐ is padded by the measured height, else the declared one, only where a header box lies over the page', () => {
    const css = cssFor({})
    // the runtime marks the section `data-uw-under-header` and gives it `--uw-header-declared`, and the
    // header's box `data-uw-header="over"`, which a layout that draws no header never renders
    expect(css).toMatch(/\[data-uw-under-header\] \{\s*--uw-header-height: 0px;\s*\}/)
    expect(css).toMatch(/:root:has\(\[data-uw-header="over"\]\) \[data-uw-under-header\] \{\s*--uw-header-height: var\(--uw-header-measured, var\(--uw-header-declared, 0px\)\);\s*\}/)
  })
})

describe("the page background in the theme's words, and one for each scheme (2026-11-28)", () => {
  const body = (css) => css.match(/\/\* Site Background \*\/\nbody \{\n  background: ([^;]+);/)[1]

  it('takes a token, which follows the scheme as it does in a section', () => {
    expect(body(cssFor({ background: 'muted' }))).toBe('var(--muted)')
  })

  it('takes a palette shade, and one with an opacity', () => {
    expect(body(cssFor({ background: 'primary-50' }))).toBe('var(--primary-50)')
    expect(body(cssFor({ background: 'neutral-900/40' }))).toBe(
      'color-mix(in srgb, var(--neutral-900) 40%, transparent)'
    )
  })

  it('keeps any other CSS value as written: a color, a gradient, an image', () => {
    expect(body(cssFor({ background: '#faf7f0' }))).toBe('#faf7f0')
    expect(body(cssFor({ background: 'url(/paper.jpg) center / cover' }))).toBe('url(/paper.jpg) center / cover')
  })

  it('⭐ { light, dark }: the light one for the page, the dark one under the dark scheme, by the selectors its tokens use', () => {
    const css = cssFor({ background: { light: 'primary-50', dark: 'primary-950' }, appearance: 'system' })
    expect(body(css)).toBe('var(--primary-50)')
    expect(css).toMatch(/\.scheme-dark body \{\n  background: var\(--primary-950\);\n\}/)
    expect(css).toMatch(/@media \(prefers-color-scheme: dark\) \{[\s\S]*:root:not\(\.scheme-light\) body \{\n    background: var\(--primary-950\);/)
  })

  it('draws the dark one only where the site has a dark scheme', () => {
    const toggled = cssFor({ background: { light: '#fff', dark: '#111' }, appearance: { allowToggle: true } })
    expect(toggled).toContain('.scheme-dark body {\n  background: #111;')
    expect(toggled).not.toContain(':root:not(.scheme-light) body')
    expect(cssFor({ background: { light: '#fff', dark: '#111' } })).not.toContain('#111')
  })

  it('a value that is none leaves the page `section`, as before', () => {
    for (const none of [false, '', null]) {
      expect(body(cssFor({ background: none }))).toBe('var(--section)')
      expect(processTheme({ background: none }).warnings.filter((w) => w.includes('background'))).toEqual([])
    }
  })

  it('a dark one alone keeps the default page under the light scheme', () => {
    const css = cssFor({ background: { dark: 'neutral-900' }, appearance: { allowToggle: true } })
    expect(body(css)).toBe('var(--section)')
    expect(css).toContain('.scheme-dark body {\n  background: var(--neutral-900);')
  })

  it("keeps the processed shape: `background` a string, `darkBackground` only when given", () => {
    expect(processTheme({ background: 'muted' }).config.background).toBe('var(--muted)')
    expect(processTheme({ background: 'muted' }).config).not.toHaveProperty('darkBackground')
    expect(processTheme({ background: { light: 'muted', dark: 'card' } }).config).toMatchObject({
      background: 'var(--muted)',
      darkBackground: 'var(--card)',
    })
  })

  it('names what it leaves out: a key of a section\'s background, a value that could end its rule', () => {
    const shape = processTheme({ background: { color: 'primary-50' } })
    expect(shape.config.background).toBeNull()
    expect(shape.warnings).toContain(
      "theme: background: `color` — the page's background is a value, or one for each scheme ({ light, dark }) — not read"
    )
    const unsafe = processTheme({ background: { light: 'red; } body { color: red' } })
    expect(unsafe.config.background).toBeNull()
    expect(unsafe.warnings.some((w) => w.startsWith('theme: background.light: '))).toBe(true)
    expect(body(cssFor({ background: { color: 'primary-50' } }))).toBe('var(--section)')
  })
})
