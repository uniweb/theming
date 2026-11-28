/**
 * Surfaces: the color a section sits on and the tokens that read on it. `light` and `dark` are the
 * scheme's own two, and a section pinning one keeps it in either scheme. Every other surface follows
 * the scheme: `medium`, one step off the page in either, and a site's own, named in `theme.yml`,
 * with `dark:` for its version under a dark scheme [Diego, 2026-11-28]. ⛔ Until then a pinned
 * `medium` kept its light tokens on a dark page, and any other context name was refused.
 */

import { describe, it, expect } from 'vitest'
import { buildTheme, processTheme } from '../src/index.js'

const rule = (css, selector) => {
  const at = css.indexOf(`${selector} {`)
  return at === -1 ? null : css.slice(at, css.indexOf('}', at) + 1)
}

const DARK = { appearance: { allowToggle: true } }

describe('medium follows the scheme', () => {
  it('under a dark scheme it is one step off the dark page, with the dark context\'s text', () => {
    const css = buildTheme(DARK).css
    const dark = rule(css, '.scheme-dark .context-medium')
    expect(dark).toContain('--section: var(--neutral-900)')
    expect(dark).toContain('--card: var(--neutral-800)')
    expect(dark).toContain('--heading: white')
    // The light version is the one it always had.
    expect(rule(css, '.context-medium')).toContain('--section: var(--neutral-100)')
  })

  it('a site sets its dark version with `contexts.medium.dark`, beside the light one', () => {
    const css = buildTheme({ ...DARK, contexts: { medium: { section: 'neutral-200', dark: { section: 'neutral-800' } } } }).css
    expect(rule(css, '.context-medium')).toContain('--section: var(--neutral-200)')
    expect(rule(css, '.scheme-dark .context-medium')).toContain('--section: var(--neutral-800)')
    expect(rule(css, '.context-medium')).not.toContain('dark')
  })

  it('takes the site\'s dark text, and its surfaces from the step, not the site\'s dark cards', () => {
    // uniweb-io-v3's dark context: its cards are its muted color, neutral-900.
    const css = buildTheme({ ...DARK, contexts: { dark: { body: 'neutral-200', card: 'neutral-900' } } }).css
    const dark = rule(css, '.scheme-dark .context-medium')
    expect(dark).toContain('--body: var(--neutral-200)')
    expect(dark).toContain('--card: var(--neutral-800)')
  })

  it('the payload carries only what the dark version changes, not a second copy of the dark context', () => {
    const { config } = processTheme(DARK)
    expect(Object.keys(config.darkContexts.medium).sort()).toEqual(['border', 'card', 'muted', 'section'])
  })

  it('a site with no dark scheme writes no dark version', () => {
    expect(buildTheme({}).css).not.toContain('.scheme-dark .context-medium')
  })

  it('follows the visitor\'s own preference too, on a site that does', () => {
    const css = buildTheme({ appearance: { default: 'system' } }).css
    expect(css).toMatch(/@media \(prefers-color-scheme: dark\) \{[\s\S]*:root:not\(\.scheme-light\) \.context-medium \{[\s\S]*--section: var\(--neutral-900\)/)
  })
})

describe('a site\'s own surfaces', () => {
  const brand = { section: 'primary-50', card: 'white', dark: { section: 'primary-950', card: 'primary-900' } }

  it('a new name is a surface: its class, built on the site\'s light context', () => {
    const css = buildTheme({ ...DARK, contexts: { light: { link: 'primary-700' }, brand } }).css
    const light = rule(css, '.context-brand')
    expect(light).toContain('--section: var(--primary-50)')
    expect(light).toContain('--card: white')
    expect(light).toContain('--link: var(--primary-700)')
  })

  it('with `dark:` it follows the scheme, built on the site\'s dark context', () => {
    const css = buildTheme({ ...DARK, contexts: { dark: { link: 'primary-300' }, brand } }).css
    const dark = rule(css, '.scheme-dark .context-brand')
    expect(dark).toContain('--section: var(--primary-950)')
    expect(dark).toContain('--link: var(--primary-300)')
  })

  it('without `dark:` it keeps its light version in both schemes, as a pinned light band does', () => {
    const css = buildTheme({ ...DARK, contexts: { mint: { section: 'accent-50' } } }).css
    expect(rule(css, '.context-mint')).toContain('--section: var(--accent-50)')
    expect(css).not.toContain('.scheme-dark .context-mint')
  })

  it('a name no class can hold is left out, with a warning, and the theme still builds', () => {
    const { config, warnings, errors } = processTheme({ contexts: { 'Brand Band': { section: 'primary-50' } } })
    expect(config.contexts).not.toHaveProperty('Brand Band')
    expect([...warnings, ...errors].join('\n')).toMatch(/Brand Band/)
  })

  it('`light` and `dark` have no dark version: they are the scheme\'s own', () => {
    const { warnings } = processTheme({ contexts: { light: { dark: { section: 'neutral-900' } } } })
    expect(warnings.join('\n')).toMatch(/contexts\.light\.dark/)
  })
})

describe('named backgrounds', () => {
  it('keeps each as written, for core to resolve when a section names it', () => {
    const { config } = processTheme({ backgrounds: { glow: { gradient: { start: 'primary-200/40', end: 'transparent' } }, hero: '/images/hero.jpg' } })
    expect(config.backgrounds).toEqual({ glow: { gradient: { start: 'primary-200/40', end: 'transparent' } }, hero: '/images/hero.jpg' })
  })

  it('a name that is a token or a palette shade would shadow a color: left out, with a warning', () => {
    const { config, warnings } = processTheme({ backgrounds: { muted: '/a.jpg', 'primary-100': '/b.jpg', 'Big Glow': '/c.jpg', ok: '/d.jpg' } })
    expect(Object.keys(config.backgrounds)).toEqual(['ok'])
    expect(warnings.join('\n')).toMatch(/backgrounds\.muted/)
    expect(warnings.join('\n')).toMatch(/backgrounds\.primary-100/)
  })

  it('a theme with none carries none', () => {
    expect(processTheme({}).config).not.toHaveProperty('backgrounds')
  })

  it('`surface`, the key\'s first name, is not read: a warning names `theme`', () => {
    const { warnings } = processTheme({ backgrounds: { night: { color: 'neutral-950', surface: 'dark' } } })
    expect(warnings.join('\n')).toMatch(/backgrounds\.night\.surface is `theme`/)
  })
})
