/**
 * Readable text (src/readable.js): a context's text reads on each of its surfaces, whatever
 * colours a site picks; a token the site sets is drawn as set; a token that reads is left as it is.
 *
 * The values are read back here as a browser reads them — a palette shade through `var()`, and
 * `color-mix(in oklch, X p%, black|white)` with X's hue — independently of the module's own
 * reading, and measured with WCAG's contrast ratio.
 */
import { describe, it, expect } from 'vitest'
import { processTheme } from '../src/processor.js'
import { contrastRatio, withReadableText } from '../src/readable.js'
import { parseColor, generatePalettes } from '../src/shade-generator.js'
import { getDefaultContextTokens } from '../src/css-generator.js'

function read(value, tokens, palettes, depth = 0) {
  const v = String(value).trim()
  if (depth > 6) throw new Error(`too deep: ${v}`)
  const mix = v.match(/^color-mix\(in oklch,\s*(.+)\s+(\d+)%,\s*(black|white)\)$/)
  if (mix) {
    const inner = read(mix[1], tokens, palettes, depth + 1)
    const share = Number(mix[2]) / 100
    const end = mix[3] === 'white' ? 1 : 0
    return { l: share * inner.l + (1 - share) * end, c: share * inner.c, h: inner.h }
  }
  const ref = v.match(/^var\(--([a-z0-9-]+)\)$/)
  if (ref) {
    const shade = ref[1].match(/^(.+)-(\d+)$/)
    if (shade && palettes[shade[1]]?.[shade[2]]) return read(palettes[shade[1]][shade[2]], tokens, palettes, depth + 1)
    return read(tokens[ref[1]], tokens, palettes, depth + 1)
  }
  if (v === 'white') return { l: 1, c: 0, h: 0 }
  if (v === 'black') return { l: 0, c: 0, h: 0 }
  return parseColor(v)
}

const NEUTRALS = ['stone', 'zinc', 'neutral', 'gray', 'slate', '#8a8f98', '#5c6670']
const PRIMARIES = ['#3b82f6', '#0ea5e9', '#1e3a8a', '#eab308', '#16a34a', '#dc2626', '#8b5cf6', '#f97316']
const SURFACES = ['section', 'card', 'muted']
const TEXT = ['body', 'heading', 'subtle', 'link', 'link-hover']
const STATUSES = ['success', 'warning', 'error', 'info']

/** Every context a page can show: the three, and `medium` under a dark scheme. */
function contextsOf(config) {
  return {
    light: config.contexts.light,
    medium: config.contexts.medium,
    dark: config.contexts.dark,
    'medium (dark scheme)': { ...config.contexts.dark, ...config.darkContexts.medium },
  }
}

describe('readable text', () => {
  it('reads at 4.5:1 on every surface, in every context, for any palette', () => {
    const failures = []
    for (const neutral of NEUTRALS) {
      for (const primary of PRIMARIES) {
        const { config } = processTheme({ colors: { primary, neutral } })
        for (const [context, tokens] of Object.entries(contextsOf(config))) {
          const at = (name) => read(tokens[name], tokens, config.palettes)
          const pairs = [
            ...[...TEXT, ...STATUSES].flatMap((text) => SURFACES.map((surface) => [text, surface, 4.5])),
            ...STATUSES.map((status) => [status, `${status}-subtle`, 4.5]),
            ['accent', 'section', 3],
            ['primary-foreground', 'primary', 4.5],
            ['primary-foreground', 'primary-hover', 4.5],
            ['secondary-foreground', 'secondary', 4.5],
            ['secondary-foreground', 'secondary-hover', 4.5],
          ]
          for (const [text, surface, target] of pairs) {
            const ratio = contrastRatio(at(text), at(surface))
            if (ratio < target) failures.push(`${neutral}/${primary} ${context}: ${text} on ${surface} ${ratio.toFixed(2)}`)
          }
        }
      }
    }
    expect(failures).toEqual([])
  })

  it('moves the dark context’s captions, which read at 4.4:1 on a card, by the least that reads', () => {
    const { config } = processTheme({ colors: { neutral: 'zinc' } })
    const subtle = config.contexts.dark.subtle
    expect(subtle).toMatch(/^color-mix\(in oklch, var\(--neutral-400\) \d+%, white\)$/)
    const share = Number(subtle.match(/(\d+)%/)[1])
    // One percent less of the shade would still read: the next percent up doesn't.
    const tokens = config.contexts.dark
    const on = SURFACES.map((s) => read(tokens[s], tokens, config.palettes))
    const at = (p) => read(`color-mix(in oklch, var(--neutral-400) ${p}%, white)`, tokens, config.palettes)
    expect(Math.min(...on.map((s) => contrastRatio(at(share), s)))).toBeGreaterThanOrEqual(4.5)
    expect(Math.min(...on.map((s) => contrastRatio(at(share + 1), s)))).toBeLessThan(4.55)
  })

  it('leaves a token that reads as it is written', () => {
    const { config } = processTheme({ colors: { primary: '#1d4ed8', neutral: 'stone' } })
    expect(config.contexts.light.body).toBe('var(--neutral-950)')
    expect(config.contexts.light.heading).toBe('var(--neutral-900)')
    expect(config.contexts.dark.heading).toBe('white')
    expect(config.contexts.light['primary-foreground']).toBe('white')
  })

  it('draws a token the site sets as set, even one that does not read', () => {
    const { config } = processTheme({
      colors: { neutral: 'stone' },
      contexts: { light: { subtle: 'neutral-400' }, dark: { link: 'primary-600' } },
    })
    expect(config.contexts.light.subtle).toBe('var(--neutral-400)')
    expect(config.contexts.dark.link).toBe('var(--primary-600)')
    // `medium` under a dark scheme is the dark context with its surfaces: the site's dark link holds there too.
    expect(config.darkContexts.medium.link ?? config.contexts.dark.link).toBe('var(--primary-600)')
  })

  it('measures a text token against the surfaces the site set', () => {
    const { config } = processTheme({ colors: { neutral: 'stone' }, contexts: { light: { card: 'neutral-300' } } })
    const tokens = config.contexts.light
    expect(contrastRatio(read(tokens.subtle, tokens, config.palettes), read(tokens.card, tokens, config.palettes))).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps the palette in a moved token, so a section with a palette of its own takes it along', () => {
    const { config } = processTheme({ colors: { primary: '#0ea5e9' } })
    expect(config.contexts.light.link).toMatch(/^color-mix\(in oklch, var\(--primary-600\) \d+%, black\)$/)
  })

  it('gives a light brand’s button dark text, and moves a fill only as far as the text needs', () => {
    const { config } = processTheme({ colors: { primary: '#eab308' } })
    const light = config.contexts.light
    expect(light['primary-foreground']).not.toBe('white')
    const text = read(light['primary-foreground'], light, config.palettes)
    for (const fill of ['primary', 'primary-hover']) {
      expect(contrastRatio(text, read(light[fill], light, config.palettes))).toBeGreaterThanOrEqual(4.5)
    }
    // A dark brand keeps white text on its fills, untouched.
    const navy = processTheme({ colors: { primary: '#1e3a8a' } }).config.contexts.light
    expect([navy['primary-foreground'], navy.primary, navy['primary-hover']]).toEqual(['white', 'var(--primary-600)', 'var(--primary-700)'])
  })

  it('keeps a button text the site sets, and reads its fills against it', () => {
    const { config } = processTheme({ colors: { primary: '#0ea5e9' }, contexts: { light: { 'primary-foreground': 'white' } } })
    const light = config.contexts.light
    expect(light['primary-foreground']).toBe('white')
    expect(contrastRatio({ l: 1, c: 0, h: 0 }, read(light.primary, light, config.palettes))).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps in a dark version only what differs from the dark context', () => {
    const { config } = processTheme({ colors: { neutral: 'stone' } })
    for (const [token, value] of Object.entries(config.darkContexts.medium)) {
      if (!['section', 'card', 'muted', 'border'].includes(token)) expect(value).not.toBe(config.contexts.dark[token])
    }
    expect(Object.keys(config.darkContexts.medium)).toEqual(expect.arrayContaining(['section', 'card', 'muted', 'border']))
  })

  it('leaves a value it cannot measure alone: a colour with transparency, a surface it cannot read', () => {
    const palettes = generatePalettes({ primary: '#3b82f6', neutral: '#78716c' })
    const tokens = { ...getDefaultContextTokens().light, subtle: 'color-mix(in srgb, var(--neutral-600) 40%, transparent)' }
    expect(withReadableText(tokens, [], palettes).subtle).toBe(tokens.subtle)
    const unreadable = { ...getDefaultContextTokens().light, section: 'url(/x.png)', card: 'transparent', muted: 'inherit', link: 'var(--primary-300)' }
    expect(withReadableText(unreadable, [], palettes).link).toBe('var(--primary-300)')
  })

  it('is the same theme when processed again', () => {
    const once = processTheme({ colors: { primary: '#0ea5e9', neutral: 'zinc' } }).config
    const twice = processTheme({ colors: once.colors, contexts: once.contexts }).config
    expect(twice.contexts).toEqual(once.contexts)
  })
})
