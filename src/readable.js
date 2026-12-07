/**
 * Readable text: a context's text reads on each of the context's surfaces.
 *
 * ⭐ A context's text tokens start from a shade of the site's palettes (`subtle` from neutral-600, a
 * link from primary-600), and a palette places the site's own colour at 500 and spreads the other
 * shades around it (`generateShades`). So a shade's lightness follows the colour the site picked,
 * and no shade chosen in advance reads on every surface: a light primary's 600 is a pale link, a
 * light neutral's 600 a pale caption. The status colours are fixed, and on a light surface they
 * never read as text (green-600 on white is 3.3:1).
 *
 * So each text token a site leaves to the theme is measured against its context's surfaces
 * (`section`, `card`, `muted`, and a status's own tint) and, where it falls short of WCAG's
 * contrast for text, mixed toward black or white by the least that reads, in OKLCH, so it keeps its
 * hue: `color-mix(in oklch, var(--neutral-400) 88%, white)`. It still names the palette, so a
 * section that brings a palette of its own (`theme: { colors }`) takes the token with it. A
 * button's text is its own colour or the other end (white, near-black), whichever reads on the
 * fill and on its hover. A token the site sets is drawn as set, and a token that already reads is
 * left as it is.
 *
 * Runs where the theme is processed (`processTheme`): a site's build, and the runtime for a site
 * the backend hosts, so a site has it at its next build or publish, with nothing stored.
 *
 * @module @uniweb/theming/readable
 */
import { parseColor, oklchToRgb } from './shade-generator.js'

/**
 * The surfaces a context's text sits on. `muted` carries text too: kit's table rows and headers,
 * its callouts and code, a menu entry under the pointer.
 */
const SURFACES = ['section', 'card', 'muted']

/**
 * Each text token, the contrast it needs (4.5:1 is WCAG AA for text at body size) and the surfaces
 * it needs it on. A status's text also sits on its own tint (`bg-success-subtle`). An accent is the
 * brand's own colour, for emphasis at display size on the section (a hero, a wordmark, a section's
 * label), where AA is 3:1 [Diego, 2026-07-24, theming `6661a55`: "decorative emphasis should not
 * pay for contrast it doesn't need"]: it moves only where it can't be read even there, as a yellow
 * on a light section can't.
 */
const TEXT = {
  body: { target: 4.5, on: SURFACES },
  heading: { target: 4.5, on: SURFACES },
  subtle: { target: 4.5, on: SURFACES },
  link: { target: 4.5, on: SURFACES },
  'link-hover': { target: 4.5, on: SURFACES },
  accent: { target: 3, on: ['section'] },
  success: { target: 4.5, on: [...SURFACES, 'success-subtle'] },
  warning: { target: 4.5, on: [...SURFACES, 'warning-subtle'] },
  error: { target: 4.5, on: [...SURFACES, 'error-subtle'] },
  info: { target: 4.5, on: [...SURFACES, 'info-subtle'] },
}

/** A button's text, and the fills it sits on. */
const BUTTONS = {
  'primary-foreground': ['primary', 'primary-hover'],
  'secondary-foreground': ['secondary', 'secondary-hover'],
}

/**
 * How much more than the contrast it needs a moved token is given: a browser draws a colour in
 * whole 8-bit steps and maps one outside sRGB its own way, which can cost a few hundredths.
 */
const MARGIN = 0.05

const WHITE = { l: 1, c: 0, h: 0 }
const BLACK = { l: 0, c: 0, h: 0 }

/**
 * A token's value as an OKLCH colour, or null when it isn't one that can be measured: a palette
 * shade (`var(--neutral-600)`), another token (`var(--link)`), or a colour as written. A colour
 * with transparency shows what lies under it, so it is not measured.
 */
function colorOf(value, tokens, palettes, depth = 0) {
  if (typeof value !== 'string' || depth > 4) return null
  const v = value.trim().toLowerCase()
  const ref = v.match(/^var\(--([a-z0-9-]+)\)$/)
  if (ref) {
    const shade = ref[1].match(/^([a-z][a-z0-9-]*)-(\d+)$/)
    if (shade && palettes?.[shade[1]]?.[shade[2]]) return colorOf(palettes[shade[1]][shade[2]], tokens, palettes, depth + 1)
    return Object.hasOwn(tokens, ref[1]) ? colorOf(tokens[ref[1]], tokens, palettes, depth + 1) : null
  }
  if (v === 'white') return WHITE
  if (v === 'black') return BLACK
  if (v.includes('/') || /^(rgba|hsla)\(/.test(v) || /^#([0-9a-f]{4}|[0-9a-f]{8})$/.test(v)) return null
  if (!/^(#[0-9a-f]{3}$|#[0-9a-f]{6}$|oklch\(|rgb\(|hsl\()/.test(v)) return null
  try {
    return parseColor(v)
  } catch {
    return null
  }
}

/** A colour's relative luminance, as WCAG measures it on the 8-bit colour a screen draws. */
function luminance({ l, c, h }) {
  const { r, g, b } = oklchToRgb(l, c, Number.isFinite(h) ? h : 0)
  const linear = (x) => ((x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

/** WCAG's contrast ratio between two colours. */
export function contrastRatio(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

const lowest = (color, surfaces) => Math.min(...surfaces.map((surface) => contrastRatio(color, surface)))

/** `color` with `share` of it kept and the rest black (`end` 0) or white (`end` 1), as `color-mix(in oklch, …)` mixes them. */
const mixed = ({ l, c, h }, share, end) => ({ l: share * l + (1 - share) * end, c: share * c, h })

/**
 * The value that reads at `target` on every surface, and its colour: the token as it is when it
 * does, else the token mixed toward black or white, whichever reads better, keeping as much of it,
 * in whole percent, as still reads.
 */
function readable(value, color, surfaces, target) {
  const need = target + MARGIN
  if (lowest(color, surfaces) >= need) return { value, color }
  const end = lowest(WHITE, surfaces) >= lowest(BLACK, surfaces) ? 1 : 0
  // `kept` always reads, as near as the surfaces allow; `lost` never does.
  let kept = 0
  let lost = 100
  while (lost - kept > 1) {
    const share = (kept + lost) >> 1
    if (lowest(mixed(color, share / 100, end), surfaces) >= need) kept = share
    else lost = share
  }
  const other = end ? 'white' : 'black'
  return {
    value: kept === 0 ? other : `color-mix(in oklch, ${value} ${kept}%, ${other})`,
    color: mixed(color, kept / 100, end),
  }
}

/**
 * A button's text and fills (`primary-foreground` on `primary` and `primary-hover`). One colour of
 * text has to read on the fill and on its hover, and a brand of middling lightness can sit on both
 * sides of where white stops reading: in a dark context the hover is the lighter shade. So the text
 * is its own colour or the other end (white, near-black), whichever asks the fills to move least,
 * and a fill that doesn't read with it is moved away from it by the least that reads. A text or a
 * fill the site set stays; when the site's own fills read with neither, the text moves instead.
 */
function readableButton(tokens, result, own, palettes, textName, fillNames) {
  const text = { value: tokens[textName], color: colorOf(tokens[textName], tokens, palettes) }
  const fills = fillNames
    .filter((name) => Object.hasOwn(tokens, name))
    .map((name) => ({ name, value: tokens[name], color: colorOf(tokens[name], tokens, palettes) }))
    .filter((fill) => fill.color)
  if (!text.color || fills.length === 0) return
  const candidates = [text]
  if (!own.has(textName)) {
    const value = luminance(text.color) > 0.18 ? 'var(--neutral-950)' : 'white'
    const color = colorOf(value, tokens, palettes)
    if (color) candidates.push({ value, color })
  }
  let best = null
  for (const candidate of candidates) {
    let cost = 0
    const moved = {}
    for (const fill of fills) {
      if (contrastRatio(candidate.color, fill.color) >= 4.5 + MARGIN) continue
      if (own.has(fill.name)) {
        cost = Infinity
        break
      }
      const next = readable(fill.value, fill.color, [candidate.color], 4.5)
      cost += Math.abs(next.color.l - fill.color.l)
      moved[fill.name] = next.value
    }
    if (!best || cost < best.cost) best = { candidate, cost, moved }
  }
  if (best.cost === Infinity) {
    // The site's own fills: the text that reads better on them, moved as far as it reads.
    if (!own.has(textName)) {
      const on = fills.map((fill) => fill.color)
      const better = candidates.reduce((a, b) => (lowest(b.color, on) > lowest(a.color, on) ? b : a))
      result[textName] = readable(better.value, better.color, on, 4.5).value
    }
    return
  }
  result[textName] = best.candidate.value
  Object.assign(result, best.moved)
}

/**
 * A context's tokens with its text made to read on its surfaces.
 *
 * @param {Object} tokens - the context's tokens: the defaults with the site's over them
 * @param {Iterable<string>} own - the tokens the site set, which are drawn as set
 * @param {Object} palettes - the site's palettes (`generatePalettes`)
 * @returns {Object} the tokens, each text token that didn't read replaced by one that does
 */
export function withReadableText(tokens, own, palettes) {
  const set = new Set(own)
  const result = { ...tokens }
  const color = (name) => colorOf(tokens[name], tokens, palettes)
  for (const [name, { target, on }] of Object.entries(TEXT)) {
    if (set.has(name) || !Object.hasOwn(tokens, name)) continue
    const text = color(name)
    const surfaces = on.map(color).filter(Boolean)
    if (text && surfaces.length > 0) result[name] = readable(tokens[name], text, surfaces, target).value
  }
  for (const [name, fills] of Object.entries(BUTTONS)) {
    if (Object.hasOwn(tokens, name)) readableButton(tokens, result, set, palettes, name, fills)
  }
  return result
}
