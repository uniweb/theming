import { describe, it, expect } from 'vitest'
import { buildTheme } from '../src/index.js'
import { designChoices } from '../src/design-layer.js'

const cssOf = (theme, options) => buildTheme(theme, options).css

describe("the design layer's choices", () => {
  it('writes nothing for a site that chooses nothing', () => {
    expect(cssOf({})).not.toMatch(/Design layer|--uw-(shape|depth|space|headings|lines)/)
  })

  it('passes each choice on as a variable naming its step', () => {
    const css = cssOf({ shape: 'round', depth: 'strong', space: 'compact', type: { headings: 'dramatic', lines: 'relaxed' } })
    expect(css).toMatch(/--uw-shape: var\(--uw-shape-round\);/)
    expect(css).toMatch(/--uw-depth: var\(--uw-depth-strong\);/)
    expect(css).toMatch(/--uw-space: var\(--uw-space-compact\);/)
    expect(css).toMatch(/--uw-headings: var\(--uw-headings-dramatic\);/)
    expect(css).toMatch(/--uw-lines: var\(--uw-lines-relaxed\);/)
  })

  it("holds no scale: the theme writes none of the variables a foundation's scale reads", () => {
    const css = cssOf({ shape: 'square', depth: 'none' })
    expect(css).not.toMatch(/--radius-|--tw-shadow|\.shadow-/)
  })

  it("passes a step it doesn't know, which a foundation that doesn't name it leaves alone", () => {
    expect(designChoices({ shape: 'pill' })).toEqual({ 'uw-shape': 'var(--uw-shape-pill)' })
  })

  it("reports a value that can't name a step, and writes nothing of it", () => {
    const { css, warnings } = buildTheme({ shape: 'round; } body { display: none', depth: 3, type: 'big' })
    expect(css).not.toMatch(/Design layer|display: none/)
    expect(warnings).toContain('theme: shape: `round; } body { display: none` is not the name of a step, such as `round` — left out')
    expect(warnings).toContain('theme: depth: `3` is not the name of a step, such as `round` — left out')
    expect(warnings).toContain('theme: type: a map, such as `type: { headings: dramatic }` — left out')
  })
})
