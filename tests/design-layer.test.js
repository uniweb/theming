import { describe, it, expect } from 'vitest'
import { buildTheme } from '../src/index.js'
import { designLayer } from '../src/design-layer.js'

const cssOf = (theme, options) => buildTheme(theme, options).css

describe('the design layer', () => {
  it('writes nothing for a site that sets none of it, or each to its default', () => {
    expect(cssOf({})).not.toMatch(/Design layer/)
    expect(cssOf({ shape: 'soft', depth: 'medium', space: 'comfortable', type: { headings: 'standard' } })).not.toMatch(/Design layer/)
  })

  it('sets the radius scale by the shape', () => {
    expect(cssOf({ shape: 'round' })).toMatch(/--radius-lg: 1rem;/)
    expect(cssOf({ shape: 'sharp' })).toMatch(/--radius-lg: 0.25rem;/)
    const square = cssOf({ shape: 'square' })
    expect(square).toMatch(/--radius-xs: 0;/)
    expect(square).toMatch(/--radius-4xl: 0;/)
  })

  it("moves each heading size to its neighbour's, with its line height", () => {
    const dramatic = cssOf({ type: { headings: 'dramatic' } })
    expect(dramatic).toMatch(/--text-xl: 1.5rem;/)
    expect(dramatic).toMatch(/--text-xl--line-height: calc\(2 \/ 1.5\);/)
    expect(dramatic).toMatch(/--text-9xl: 10rem;/)
    const modest = cssOf({ type: { headings: 'modest' } })
    expect(modest).toMatch(/--text-xl: 1.125rem;/)
    expect(modest).toMatch(/--text-9xl: 6rem;/)
    // The body sizes stay as they are.
    expect(dramatic).not.toMatch(/--text-base:/)
    expect(dramatic).not.toMatch(/--text-lg:/)
  })

  it("scales the foundation's own section padding from the default it declares", () => {
    const foundationVars = { 'section-padding-y': { default: 'clamp(3rem, 8vw, 6rem)' }, 'section-padding-x': '1.5rem' }
    const css = cssOf({ space: 'compact' }, { foundationVars })
    expect(css).toMatch(/--section-padding-y: calc\(clamp\(3rem, 8vw, 6rem\) \* 0.75\);/)
    expect(css).toMatch(/--section-padding-x: calc\(1.5rem \* 0.75\);/)
    // A foundation that declares none has nothing to scale.
    expect(cssOf({ space: 'compact' })).not.toMatch(/section-padding/)
  })

  it("leaves what the site sets in vars: to the site", () => {
    const foundationVars = { 'section-padding-y': { default: '5rem' } }
    const css = cssOf({ space: 'spacious', vars: { 'section-padding-y': '2rem' } }, { foundationVars })
    expect(css).not.toMatch(/calc\(5rem/)
    expect(css).toMatch(/--section-padding-y: 2rem;/)
    const { vars } = designLayer({ shape: 'round' }, { siteVars: { 'radius-lg': '12px' } })
    expect(vars).not.toHaveProperty('radius-lg')
    expect(vars).toHaveProperty('radius-md', '0.75rem')
  })

  it("writes the design layer after the foundation's variables, so it wins over their defaults", () => {
    const css = cssOf({ space: 'compact' }, { foundationVars: { 'section-padding-y': { default: '5rem' } } })
    expect(css.indexOf('/* Design layer */')).toBeGreaterThan(css.indexOf('/* Foundation Variables */'))
  })

  it("sets each shadow utility's geometry by the depth, keeping its colour variable", () => {
    const none = cssOf({ depth: 'none' })
    expect(none).toMatch(/\.shadow-lg\{--tw-shadow:0 0 #0000\}/)
    const strong = cssOf({ depth: 'strong' })
    expect(strong).toMatch(/\.shadow-lg\{--tw-shadow:0 15px 22.5px -4.5px var\(--tw-shadow-color,#00000029\), 0 6px 9px -6px var\(--tw-shadow-color,#00000029\)\}/)
    const light = cssOf({ depth: 'light' })
    expect(light).toMatch(/\.shadow-md\{--tw-shadow:0 2.4px 3.6px -0.6px var\(--tw-shadow-color,#0000000f\)/)
  })

  it('reports a value off its scale, and leaves it out', () => {
    const { css, warnings } = buildTheme({ shape: 'pill', depth: 3, type: 'big' })
    expect(css).not.toMatch(/Design layer/)
    expect(warnings).toContain('theme: shape: `pill` is not one of square | sharp | soft | round — left out')
    expect(warnings).toContain('theme: depth: `3` is not one of none | light | medium | strong — left out')
    expect(warnings).toContain('theme: type: a map, such as `type: { headings: dramatic }` — left out')
  })
})

describe("the design layer's line height", () => {
  it("moves the body sizes' line heights and the leading scale together", () => {
    const relaxed = buildTheme({ type: { lines: 'relaxed' } }).css
    expect(relaxed).toMatch(/--text-base--line-height: 1.68;/)
    expect(relaxed).toMatch(/--leading-normal: 1.68;/)
    expect(relaxed).not.toMatch(/--text-xl--line-height/)
    expect(buildTheme({ type: { lines: 'tight' } }).css).toMatch(/--leading-relaxed: 1.463;/)
    expect(buildTheme({ type: { lines: 'normal' } }).css).not.toMatch(/Design layer/)
  })
})
