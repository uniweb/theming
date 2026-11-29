/**
 * A site's design layer: `shape`, `depth`, `space` and `type` in its theme, each a named step on one
 * scale that every foundation using the scale follows. A site that sets none of them, or sets each to
 * its default, emits nothing: the default is the look a site has today.
 *
 * Each reaches the page through what a foundation's CSS already reads. Tailwind compiles a utility to
 * read a theme variable, and the theme's CSS sits outside any layer, so a value set here wins over the
 * default a foundation's stylesheet declares in `@layer theme`:
 *   shape    --radius-xs … --radius-4xl, which `rounded-*` reads
 *   type     headings: --text-xl … --text-9xl and their line heights, which `text-*` reads;
 *            lines: the body sizes' line heights (`text-xs` … `text-lg`) and the `leading-*` scale
 *   space    the foundation's own `section-padding-y` and `section-padding-x`, scaled from the
 *            defaults it declares, so each design keeps its proportions
 *   depth    the shadow scale. Tailwind writes each shadow's geometry into its utility, so no
 *            variable reaches it: each `shadow-*` utility's `--tw-shadow` is set again here, with
 *            the utility's own colour variable kept
 *
 * Precedence: a foundation var's declared default, then the design layer, then the site's own
 * `vars:`. A site that sets `section-padding-y` under `vars:` keeps it whatever `space` says.
 *
 * @module @uniweb/theming/design-layer
 */

/** Each dimension's scale, its default first among equals: the names an editor offers. */
export const DESIGN_SCALES = {
  shape: ['square', 'sharp', 'soft', 'round'],
  depth: ['none', 'light', 'medium', 'strong'],
  space: ['compact', 'comfortable', 'spacious'],
  headings: ['modest', 'standard', 'dramatic'],
  lines: ['tight', 'normal', 'relaxed'],
}
export const DESIGN_DEFAULTS = { shape: 'soft', depth: 'medium', space: 'comfortable', headings: 'standard', lines: 'normal' }

// Tailwind's radius scale, in rem, and how far each shape takes it.
const RADII = { xs: 0.125, sm: 0.25, md: 0.375, lg: 0.5, xl: 0.75, '2xl': 1, '3xl': 1.5, '4xl': 2 }
const SHAPE = { square: 0, sharp: 0.5, soft: 1, round: 2 }

// Tailwind's type scale from `lg` up, as [name, size in rem, line height], and one step past `9xl`
// for a heading scale moved up. A heading scale moves each size to its neighbour's.
const SIZES = [
  ['lg', 1.125, 'calc(1.75 / 1.125)'],
  ['xl', 1.25, 'calc(1.75 / 1.25)'],
  ['2xl', 1.5, 'calc(2 / 1.5)'],
  ['3xl', 1.875, 'calc(2.25 / 1.875)'],
  ['4xl', 2.25, 'calc(2.5 / 2.25)'],
  ['5xl', 3, '1'],
  ['6xl', 3.75, '1'],
  ['7xl', 4.5, '1'],
  ['8xl', 6, '1'],
  ['9xl', 8, '1'],
  [null, 10, '1'],
]
const HEADINGS = { modest: -1, standard: 0, dramatic: 1 }

// Line height: the body sizes' own (Tailwind's, as numbers) and the `leading-*` scale, both moved by
// the same factor. A heading's line height is the heading scale's.
const BODY_LEADING = { xs: 1 / 0.75, sm: 1.25 / 0.875, base: 1.5, lg: 1.75 / 1.125 }
const LEADING = { tight: 1.25, snug: 1.375, normal: 1.5, relaxed: 1.625, loose: 2 }
const LINES = { tight: 0.9, normal: 1, relaxed: 1.12 }

const SPACE = { compact: 0.75, comfortable: 1, spacious: 1.33 }

// Tailwind's shadow scale, each layer [x, y, blur, spread, alpha], and how each depth moves it: the
// geometry by the first factor, the darkness by the second.
const SHADOWS = {
  '2xs': [[0, 1, 0, 0, 0.05]],
  xs: [[0, 1, 2, 0, 0.05]],
  sm: [[0, 1, 3, 0, 0.1], [0, 1, 2, -1, 0.1]],
  md: [[0, 4, 6, -1, 0.1], [0, 2, 4, -2, 0.1]],
  lg: [[0, 10, 15, -3, 0.1], [0, 4, 6, -4, 0.1]],
  xl: [[0, 20, 25, -5, 0.1], [0, 8, 10, -6, 0.1]],
  '2xl': [[0, 25, 50, -12, 0.25]],
}
const DEPTH = { none: null, light: [0.6, 0.6], medium: [1, 1], strong: [1.5, 1.6] }

const round = (n) => Math.round(n * 1000) / 1000
const px = (n) => (n === 0 ? '0' : `${round(n)}px`)
const alpha = (a) => `#000000${Math.round(Math.min(1, a) * 255).toString(16).padStart(2, '0')}`

/**
 * The site's design layer, from its theme.
 *
 * @param {Object} theme - the theme as written (`shape`, `depth`, `space`, `type: { headings }`)
 * @param {Object} [options]
 * @param {Object} [options.foundationVars] - the foundation's vars, with their declared defaults
 * @param {Object} [options.siteVars] - the vars the site sets itself, which win
 * @param {string[]} [warnings] - where a value off its scale is reported
 * @returns {{ vars: Object<string, string>, rules: string }} the variables for `:root`, and the
 *   shadow rules; both empty for a site that changes nothing
 */
export function designLayer(theme = {}, { foundationVars = {}, siteVars = {} } = {}, warnings = []) {
  const vars = {}
  const pick = (key, value, scale) => {
    if (value === undefined || value === null) return null
    if (typeof value === 'string' && Object.hasOwn(scale, value)) return value
    warnings.push(`theme: ${key}: \`${typeof value === 'string' ? value : JSON.stringify(value)}\` is not one of ${Object.keys(scale).join(' | ')} — left out`)
    return null
  }
  const own = (name) => siteVars && Object.hasOwn(siteVars, name)

  const shape = pick('shape', theme.shape, SHAPE)
  if (shape && shape !== DESIGN_DEFAULTS.shape) {
    for (const [name, rem] of Object.entries(RADII)) if (!own(`radius-${name}`)) vars[`radius-${name}`] = rem * SHAPE[shape] === 0 ? '0' : `${round(rem * SHAPE[shape])}rem`
  }

  const type = theme.type && typeof theme.type === 'object' && !Array.isArray(theme.type) ? theme.type : {}
  if (theme.type !== undefined && theme.type !== null && type !== theme.type) {
    warnings.push('theme: type: a map, such as `type: { headings: dramatic }` — left out')
  }
  const headings = pick('type.headings', type.headings, HEADINGS)
  if (headings && headings !== DESIGN_DEFAULTS.headings) {
    const step = HEADINGS[headings]
    for (let i = 1; i <= 9; i++) {
      const [name] = SIZES[i]
      const [, size, leading] = SIZES[i + step]
      if (own(`text-${name}`)) continue
      vars[`text-${name}`] = `${size}rem`
      vars[`text-${name}--line-height`] = leading
    }
  }

  const lines = pick('type.lines', type.lines, LINES)
  if (lines && lines !== DESIGN_DEFAULTS.lines) {
    for (const [name, leading] of Object.entries(BODY_LEADING)) if (!own(`text-${name}--line-height`)) vars[`text-${name}--line-height`] = String(round(leading * LINES[lines]))
    for (const [name, leading] of Object.entries(LEADING)) if (!own(`leading-${name}`)) vars[`leading-${name}`] = String(round(leading * LINES[lines]))
  }

  const space = pick('space', theme.space, SPACE)
  if (space && space !== DESIGN_DEFAULTS.space) {
    for (const name of ['section-padding-y', 'section-padding-x']) {
      const declared = foundationVars?.[name]
      const value = declared && typeof declared === 'object' ? declared.default : declared
      if (value === undefined || value === null || value === '' || own(name)) continue
      vars[name] = `calc(${value} * ${SPACE[space]})`
    }
  }

  let rules = ''
  const depth = pick('depth', theme.depth, DEPTH)
  if (depth && depth !== DESIGN_DEFAULTS.depth) {
    const lines = []
    for (const [name, layers] of Object.entries(SHADOWS)) {
      const value = DEPTH[depth]
        ? layers
            .map(([x, y, blur, spread, a]) => {
              const [g, d] = DEPTH[depth]
              return `${px(x * g)} ${px(y * g)} ${px(blur * g)} ${px(spread * g)} var(--tw-shadow-color,${alpha(a * d)})`
            })
            .join(', ')
        : '0 0 #0000'
      lines.push(`.shadow-${name}{--tw-shadow:${value}}`)
    }
    rules = lines.join('\n')
  }

  return { vars, rules }
}
