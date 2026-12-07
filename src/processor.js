/**
 * Theme Processor
 *
 * Reads, validates, and processes theme configuration from theme.yml,
 * merges with foundation defaults, and produces a complete theme config
 * ready for CSS generation.
 *
 * @module @uniweb/theming/processor
 */

import { isValidColor, generatePalettes } from './shade-generator.js'
import { getDefaultColors, getDefaultContextTokens, getDefaultMediumDarkSurface, BUILT_IN_CONTEXTS, isSurfaceName } from './css-generator.js'
import { normalizeTokenValue, normalizeColorValue, SEMANTIC_TOKENS } from './normalize.js'
import { isCssName, isCssProperty, isCssValue, isLoadableUrl, keepWritable } from './values.js'
import { validateCodeTheme, keepWritableCode } from './code-theme.js'
import { withReadableText } from './readable.js'

/**
 * Named neutral presets mapping to Tailwind gray families
 */
const NEUTRAL_PRESETS = {
  stone: '#78716c',
  zinc: '#71717a',
  gray: '#6b7280',
  slate: '#64748b',
  neutral: '#737373',
}

/**
 * The names a bracket writes for a mark of its own rather than a style (content-reader's
 * `MARK_NAMES`, 2026-11-17): `[x]{underline}`, `[2]{sup}`, `[2]{sub}`. A style by one of them
 * would never apply, so the theme leaves it out and says so. Kept here, as theming has no
 * dependencies.
 */
const MARK_NAMES = { underline: 'underline', sup: 'superscript', sub: 'subscript' }
const MARK_ELEMENTS = { underline: 'u', superscript: 'sup', subscript: 'sub' }

/**
 * Default inline text styles (content-author markdown: [text]{accent})
 * These reference semantic tokens so they adapt to context automatically
 *
 * `accent` resolves to --accent, not --link. It used to be --link, which
 * conflated two roles that have genuinely different constraints: --link means
 * "navigable text" and must stay readable at body size (4.5:1), while an accent
 * is decorative emphasis, usually at display size (3:1 suffices). Welding them
 * together meant a site that responsibly darkened its link colour also drained
 * the brand colour out of its headlines, where the darker value buys nothing.
 * It also left the `accent` colour family nearly unreachable from markdown, and
 * contradicted `callout` right below, which already used --accent.
 */
const DEFAULT_INLINE = {
  accent: {
    color: 'var(--accent)',
    'font-weight': '600',
  },
  callout: {
    color: 'var(--accent)',
    'font-weight': '600',
  },
  muted: {
    color: 'var(--subtle)',
  },
}

/**
 * Default appearance configuration
 */
const DEFAULT_APPEARANCE = {
  default: 'light',        // Default color scheme
  allowToggle: false,      // Whether to show scheme toggle
  respectSystemPreference: true, // Honor prefers-color-scheme
}

/**
 * Default font configuration
 */
const DEFAULT_FONTS = {
  body: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  heading: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  code: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Monaco, Consolas, monospace',
}

/**
 * Default application selectors for the three built-in font roles. These are
 * *defaults*: a foundation can redefine a role's `applyTo` (or add new roles)
 * via a `type: 'font'` var, so the roles and their selectors are one editable
 * font-var namespace, not a fixed contract. `heading` is scoped to h1–h3 (h4–h6
 * render near body size, where a display face reads awkwardly); `code` (formerly
 * `mono`) owns `--font-code`.
 */
const DEFAULT_FONT_ROLES = {
  body: ['body'],
  heading: ['h1', 'h2', 'h3'],
  code: ['code', 'pre', 'kbd', 'samp'],
}

// Foundation `font-*` vars that are CSS longhands, not typefaces to load.
const NON_FAMILY_FONT_VARS = new Set([
  'font-weight', 'font-style', 'font-size', 'font-stretch',
  'font-feature-settings', 'font-variation-settings', 'font-variant',
  'font-kerning', 'font-optical-sizing', 'font-synthesis',
  'font-size-adjust', 'font-smoothing', 'font-palette', 'font-language-override',
])

/**
 * A foundation var is a themeable typeface (font role) when it declares
 * `type: 'font'`, or — the inferred case — its name is `font-*` and not a known
 * CSS longhand. Exported so the build can persist the inferred `type: 'font'`
 * into schema.json (the runtime relies on the same predicate).
 */
export function isFontVar(name, config) {
  const type = typeof config === 'object' ? config?.type : undefined
  if (type === 'font') return true
  return name.startsWith('font-') && !NON_FAMILY_FONT_VARS.has(name)
}

// A font role's canonical name is bare; `font-X` and `X` are the same role.
function normalizeFontRoleName(name) {
  return name.startsWith('font-') ? name.slice(5) : name
}

// Normalize applyTo to an array of trimmed selectors (or null).
function normalizeApplyTo(applyTo) {
  if (applyTo == null) return null
  const list = Array.isArray(applyTo) ? applyTo : String(applyTo).split(',')
  const cleaned = list.map((s) => String(s).trim()).filter(Boolean)
  return cleaned.length ? cleaned : null
}


/**
 * Validate color configuration
 *
 * @param {Object} colors - Color configuration object
 * @returns {{ valid: boolean, errors: string[] }}
 */
function validateColors(colors) {
  const errors = []

  if (!colors || typeof colors !== 'object') {
    return { valid: true, errors } // No colors is valid (use defaults)
  }

  for (const [name, value] of Object.entries(colors)) {
    // Skip pre-defined palette objects
    if (typeof value === 'object' && value !== null) {
      continue
    }

    if (typeof value !== 'string') {
      errors.push(`Color "${name}" must be a string or shade object, got ${typeof value}`)
      continue
    }

    // Accept neutral preset names (stone, zinc, gray, slate, neutral)
    if (name === 'neutral' && NEUTRAL_PRESETS[value]) {
      continue
    }

    if (!isValidColor(value)) {
      errors.push(`Color "${name}" has invalid value: ${value}`)
    }
  }

  return { valid: errors.length === 0, errors }
}

/**
 * Validate context configuration
 *
 * @param {Object} contexts - Context configuration object
 * @returns {{ valid: boolean, errors: string[] }}
 */
function validateContexts(contexts) {
  const errors = []

  if (!contexts || typeof contexts !== 'object') {
    return { valid: true, errors }
  }

  // ⭐ A name other than the built-in three is a context of the site's own (`theme: brand`), its
  // class `context-<name>`, so it is a name a class can hold. ⛔ Until 2026-11-28 any other name
  // was an "unknown context".
  for (const [context, tokens] of Object.entries(contexts)) {
    if (!BUILT_IN_CONTEXTS.includes(context) && !isSurfaceName(context)) {
      errors.push(`Context "${context}" is not a context's name: lowercase letters, digits and dashes, starting with a letter`)
      continue
    }

    if (typeof tokens !== 'object' || tokens === null) {
      errors.push(`Context "${context}" must be an object`)
      continue
    }

    if (tokens.dark !== undefined && (typeof tokens.dark !== 'object' || tokens.dark === null)) {
      errors.push(`Context "${context}": \`dark\` is its version under a dark scheme, a map of tokens`)
    }
  }

  return { valid: errors.length === 0, errors }
}

/**
 * Validate font configuration
 *
 * @param {Object} fonts - Font configuration object
 * @returns {{ valid: boolean, errors: string[] }}
 */
function validateFonts(fonts) {
  const errors = []

  if (!fonts || typeof fonts !== 'object') {
    return { valid: true, errors }
  }

  // Validate imports
  if (fonts.import !== undefined) {
    if (!Array.isArray(fonts.import)) {
      errors.push('fonts.import must be an array')
    } else {
      for (const [index, item] of fonts.import.entries()) {
        if (typeof item !== 'object' || !item.url) {
          errors.push(`fonts.import[${index}] must have a "url" property`)
        }
      }
    }
  }

  return { valid: errors.length === 0, errors }
}

/**
 * Validate appearance configuration
 *
 * @param {Object} appearance - Appearance configuration
 * @returns {{ valid: boolean, errors: string[] }}
 */
function validateAppearance(appearance) {
  const errors = []

  if (!appearance || typeof appearance !== 'object') {
    // Simple string value (e.g., appearance: light)
    if (typeof appearance === 'string') {
      if (!['light', 'dark', 'system'].includes(appearance)) {
        errors.push(`Invalid appearance value: ${appearance}. Must be "light", "dark", or "system"`)
      }
    }
    return { valid: errors.length === 0, errors }
  }

  if (appearance.default && !['light', 'dark', 'system'].includes(appearance.default)) {
    errors.push(`Invalid appearance.default: ${appearance.default}`)
  }

  if (appearance.schemes !== undefined) {
    if (!Array.isArray(appearance.schemes)) {
      errors.push('appearance.schemes must be an array')
    } else {
      const validSchemes = ['light', 'dark']
      for (const scheme of appearance.schemes) {
        if (!validSchemes.includes(scheme)) {
          errors.push(`Invalid scheme: ${scheme}. Valid schemes: ${validSchemes.join(', ')}`)
        }
      }
    }
  }

  return { valid: errors.length === 0, errors }
}

/**
 * Context-aware var types (stored per light/dark context)
 */
const CONTEXT_AWARE_TYPES = new Set(['color', 'gradient'])

/**
 * Validate foundation variables configuration
 *
 * Accepts enriched var schema: { default, description, label, type, options, group, globalOnly, applyTo }
 * A `type: 'font'` var is a themeable typeface (family loads, schema tags it as
 * a font); its optional `applyTo` is a list of selectors the framework paints
 * `font-family: var(--<name>)` onto, like a built-in role.
 *
 * @param {Object} vars - Foundation variables
 * @returns {{ valid: boolean, errors: string[] }}
 */
function validateFoundationVars(vars) {
  const errors = []

  if (!vars || typeof vars !== 'object') {
    return { valid: true, errors }
  }

  for (const [name, config] of Object.entries(vars)) {
    // Variable name validation
    if (!/^[a-z][a-z0-9-]*$/i.test(name)) {
      errors.push(`Invalid variable name "${name}". Use lowercase letters, numbers, and hyphens.`)
    }

    // Config validation
    if (typeof config !== 'object' && typeof config !== 'string' && typeof config !== 'number') {
      errors.push(`Variable "${name}" must have a string, number, or config object value`)
    }
  }

  return { valid: errors.length === 0, errors }
}

/**
 * Validate complete theme configuration
 *
 * @param {Object} config - Raw theme configuration
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateThemeConfig(config) {
  const allErrors = []

  if (!config || typeof config !== 'object') {
    return { valid: true, errors: [] } // Empty config is valid (use all defaults)
  }

  const colorValidation = validateColors(config.colors)
  const contextValidation = validateContexts(config.contexts)
  const fontValidation = validateFonts(config.fonts)
  const appearanceValidation = validateAppearance(config.appearance)
  const codeValidation = validateCodeTheme(config.code)

  allErrors.push(...colorValidation.errors)
  allErrors.push(...contextValidation.errors)
  allErrors.push(...fontValidation.errors)
  allErrors.push(...appearanceValidation.errors)
  allErrors.push(...codeValidation.errors)

  return {
    valid: allErrors.length === 0,
    errors: allErrors,
  }
}

/**
 * Merge inline text styles over the framework defaults, property by property.
 *
 * Everything else in theme.yml merges at the granularity of the leaf value —
 * `contexts[name]` merges your tokens into the default context object, `colors`
 * and `appearance` merge per key. This does the same one level down, so a site
 * declares only the deltas:
 *
 *   inline:
 *     accent:
 *       font-weight: inherit    # keeps the default colour
 *
 * A shallow merge replaced the whole style object instead, so the example above
 * silently produced `span[accent] { font-weight: inherit }` with no colour at
 * all, and accented text rendered in the surrounding heading colour. The failure
 * was subtractive and invisible in the config — you had to know what the default
 * contained to notice it was gone. Three of the shipped templates carried a
 * verbatim restatement of the default `accent` style purely to work around this.
 *
 * To *drop* a default property rather than change it, give it a neutral CSS
 * value — `font-weight: inherit` to follow the surrounding text, or `initial` /
 * `unset` / `revert`. Setting a whole style to null still removes it entirely
 * (the CSS generator skips non-object entries).
 *
 * @param {Object} defaults - DEFAULT_INLINE
 * @param {Object} [overrides] - rawConfig.inline
 * @returns {Object} merged style map
 */
function mergeInlineStyles(defaults, overrides) {
  const merged = { ...defaults }

  for (const [name, style] of Object.entries(overrides || {})) {
    // Non-objects (null/false) pass through so a site can delete a default
    // style outright; anything else layers over the default of the same name.
    merged[name] =
      style && typeof style === 'object' && !Array.isArray(style)
        ? { ...(defaults[name] || {}), ...style }
        : style
  }

  return merged
}

/**
 * Normalize appearance configuration
 *
 * @param {string|Object} appearance - Raw appearance config
 * @returns {Object} Normalized appearance config
 */
function normalizeAppearance(appearance) {
  if (!appearance) {
    return { ...DEFAULT_APPEARANCE }
  }

  // Simple string value: "light", "dark", or "system"
  if (typeof appearance === 'string') {
    return {
      default: appearance,
      allowToggle: false,
      respectSystemPreference: appearance === 'system',
    }
  }

  return {
    ...DEFAULT_APPEARANCE,
    ...appearance,
  }
}

/**
 * Merge foundation variables with site overrides
 *
 * Splits variables into two groups based on their type:
 * - flat: context-independent vars (text, select, untyped) → foundationVars
 * - colorVars: context-aware vars (color, gradient) → stored per light/dark context
 *
 * @param {Object} foundationVars - Variables from foundation vars.js (with enriched schema)
 * @param {Object} siteVars - Site-level variable overrides
 * @returns {{ flat: Object, colorVars: Object }} Split variables
 */
function mergeFoundationVars(foundationVars = {}, siteVars = {}) {
  const flat = {}
  const colorVars = {}

  // Start with foundation defaults, split by type
  for (const [name, config] of Object.entries(foundationVars)) {
    const cfg = typeof config === 'object' ? { ...config } : { default: config }
    const isContextAware = CONTEXT_AWARE_TYPES.has(cfg.type)

    if (isContextAware) {
      // Default value applies to all contexts
      const defaultVal = cfg.default || ''
      colorVars[name] = { light: defaultVal, dark: defaultVal }
    } else {
      flat[name] = cfg
    }
  }

  // Apply site overrides
  for (const [name, value] of Object.entries(siteVars)) {
    // Look up type from foundation schema
    const schemaCfg = foundationVars[name]
    const type = typeof schemaCfg === 'object' ? schemaCfg?.type : undefined
    const isContextAware = CONTEXT_AWARE_TYPES.has(type)

    if (isContextAware) {
      if (typeof value === 'object' && value !== null && (value.light || value.dark)) {
        // Per-context override: { light: '#fff', dark: '#000' }
        colorVars[name] = { ...(colorVars[name] || {}), ...value }
      } else {
        // Scalar override: apply same value to all contexts
        const strVal = String(value)
        colorVars[name] = { light: strVal, dark: strVal }
      }
    } else {
      if (flat[name]) {
        // Override the default value
        flat[name].default = value
      } else {
        // New variable from site
        flat[name] = { default: value }
      }
    }
  }

  return { flat, colorVars }
}

/**
 * The variables a stylesheet can hold: a name, and a value — for a context-aware
 * one, a value per context. Anything else is left out, with a warning.
 *
 * @param {{ flat: Object, colorVars: Object }} merged - mergeFoundationVars' result
 * @param {string[]} warnings
 * @returns {{ flat: Object, colorVars: Object }}
 */
function keepWritableVars({ flat, colorVars }, warnings) {
  const keptFlat = {}
  for (const [name, cfg] of Object.entries(flat)) {
    if (!isCssName(name)) {
      warnings.push(`theme: vars: \`${name}\` is not a name a stylesheet can hold — left out`)
      continue
    }
    const value = cfg?.default
    if (value !== null && value !== undefined && value !== '' && !isCssValue(value)) {
      warnings.push(`theme: vars.${name}: ${JSON.stringify(value)} is not a CSS value — left out`)
      continue
    }
    keptFlat[name] = cfg
  }
  const keptColorVars = {}
  for (const [name, byContext] of Object.entries(colorVars)) {
    if (!isCssName(name)) {
      warnings.push(`theme: vars: \`${name}\` is not a name a stylesheet can hold — left out`)
      continue
    }
    keptColorVars[name] = keepWritable(byContext, `vars.${name}`, warnings, () => true)
  }
  return { flat: keptFlat, colorVars: keptColorVars }
}

/** A font import is a stylesheet a page loads, so its URL is one a page may load. */
function keepLoadableImports(imports, warnings) {
  if (!Array.isArray(imports)) return imports
  return imports.filter((entry) => {
    if (!entry?.url || isLoadableUrl(entry.url)) return true
    warnings.push(`theme: fonts.import: ${JSON.stringify(entry.url)} is not a URL a page may load — left out`)
    return false
  })
}

/**
 * The format names CSS defines for a face's `format()` — a closed list, so a face's
 * `format` can only ever be one of these words. ⛔ *Until 2026-10-15 it held four of
 * the seven, and an `.eot` face (`embedded-opentype`) was left out.*
 */
const FONT_FORMATS = new Set(['woff2', 'woff', 'truetype', 'opentype', 'embedded-opentype', 'svg', 'collection'])

/** A font face is written as an `@font-face` rule and a preload `<link>`. */
function keepWritableFaces(faces, warnings) {
  if (!Array.isArray(faces)) return faces
  return faces.filter((face) => {
    const ok =
      face && typeof face === 'object' &&
      (face.family === undefined || isCssValue(face.family)) &&
      (face.src === undefined || isLoadableUrl(face.src)) &&
      (face.weight === undefined || isCssValue(face.weight)) &&
      (face.style === undefined || isCssValue(face.style)) &&
      (face.format === undefined || FONT_FORMATS.has(face.format))
    if (!ok) warnings.push(`theme: fonts.faces: ${JSON.stringify(face)} is not a face a stylesheet can hold — left out`)
    return ok
  })
}

/**
 * Process raw theme configuration into a complete, validated config
 *
 * @param {Object} rawConfig - Raw theme.yml content
 * @param {Object} options - Processing options
 * @param {Object} options.foundationVars - Foundation variables from vars.js
 * @param {boolean} options.strict - Throw on validation errors (default: false)
 * @returns {{ config: Object, errors: string[], warnings: string[] }}
 */
export function processTheme(rawConfig = {}, options = {}) {
  const { foundationVars = {}, strict = false } = options
  const errors = []
  const warnings = []

  // Validate raw config
  const validation = validateThemeConfig(rawConfig)
  if (!validation.valid) {
    errors.push(...validation.errors)
    if (strict) {
      throw new Error(`Theme configuration errors:\n${errors.join('\n')}`)
    }
  }

  // Process colors
  const defaultColors = getDefaultColors()
  const rawColors = { ...(rawConfig.colors || {}) }

  // Resolve named neutral presets to hex values
  if (typeof rawColors.neutral === 'string' && NEUTRAL_PRESETS[rawColors.neutral]) {
    rawColors.neutral = NEUTRAL_PRESETS[rawColors.neutral]
  }

  // A site that declares no accent colour almost always means "my brand
  // colour" — an accent is an optional second voice, not a required one. The
  // alternative is a fixed hue nobody chose showing up wherever markdown says
  // [text]{accent} or {callout}. Falling back to primary also makes the
  // --accent token safe to use as a default elsewhere: it is always *a* brand
  // colour rather than a stock purple. The literal in DEFAULT_COLORS survives
  // only as a last resort for a site whose primary is unusable.
  const brandColor = rawColors.primary ?? defaultColors.primary
  const isUsableColor = (v) => (typeof v === 'object' && v !== null) || isValidColor(v)
  if (rawColors.accent === undefined && isUsableColor(brandColor)) {
    rawColors.accent = brandColor
  }

  // Filter to only valid colors (skip invalid ones in non-strict mode)
  const validColors = {}
  for (const [name, value] of Object.entries({ ...defaultColors, ...rawColors })) {
    // A colour's name becomes `--<name>-<shade>`, so it is a name or nothing.
    if (!isCssName(name)) {
      warnings.push(`theme: colors: \`${name}\` is not a name a stylesheet can hold — left out`)
      continue
    }
    // A pre-defined palette is written shade by shade, so each shade is a value.
    if (typeof value === 'object' && value !== null) {
      validColors[name] = value.base === undefined
        ? keepWritable(value, `colors.${name}`, warnings, (shade) => /^\d+$/.test(shade))
        : value
    } else if (isValidColor(value)) {
      validColors[name] = value
    }
    // Invalid colors are skipped (error already recorded during validation)
  }

  const colors = validColors

  // Generate color palettes (shades 50-950 for each color)
  // This is used by the Theme class for runtime color access
  const palettes = generatePalettes(colors)

  // Warn if required colors are missing
  if (!rawConfig.colors?.primary) {
    warnings.push('No primary color specified, using default blue (#3b82f6)')
  }
  if (!rawConfig.colors?.neutral) {
    warnings.push('No neutral color specified, using default stone (#78716c)')
  }

  // Process contexts (resolve bare palette refs like "primary-500" to var())
  //
  // ⭐ SURFACES. A context is a surface: the color a section sits on and the tokens that read on
  // it. `light` and `dark` are the scheme's own two, and a section pinning one keeps it in either
  // scheme. Every other surface follows the scheme: `contexts[name]` is its version under a light
  // scheme, and `darkContexts[name]` what its version under a dark one changes from the site's
  // dark context, which the dark scheme's CSS writes over it (`generateDarkSchemeCSS`): only what
  // differs, since the page's payload carries the processed theme. `medium` always has one, one step off the dark page; a site's
  // own surface has one when it gives `dark:`, and keeps its light version in both schemes when it
  // gives none [Diego, 2026-11-28]. ⛔ Until then a pinned `medium` kept its light tokens on a dark
  // page, which is why agents painted bands with `background: var(--muted)`.
  const defaultContexts = getDefaultContextTokens()
  const rawContexts = rawConfig.contexts || {}
  const contexts = {}
  const darkContexts = {}
  const tokensOf = (map, where) => {
    const normalized = {}
    for (const [token, value] of Object.entries(map || {})) {
      if (token === 'dark') continue
      normalized[token] = normalizeTokenValue(value)
    }
    return keepWritable(normalized, where, warnings)
  }
  const isMap = (value) => value && typeof value === 'object' && !Array.isArray(value)

  // The tokens the site sets in each context and each dark version, which readable text leaves as set.
  const own = {}
  const ownDark = {}
  for (const name of BUILT_IN_CONTEXTS) {
    const overrides = isMap(rawContexts[name]) ? rawContexts[name] : {}
    const set = tokensOf(overrides, `contexts.${name}`)
    own[name] = Object.keys(set)
    contexts[name] = { ...defaultContexts[name], ...set }
    if (name !== 'medium' && overrides.dark !== undefined) {
      warnings.push(`theme: contexts.${name}.dark: \`${name}\` is the same in either scheme, so it has no dark version — left out`)
    }
  }
  // `medium` under a dark scheme: the site's dark context, its surfaces one step off the dark page.
  const mediumDark = tokensOf(isMap(rawContexts.medium?.dark) ? rawContexts.medium.dark : {}, 'contexts.medium.dark')
  darkContexts.medium = { ...getDefaultMediumDarkSurface(), ...mediumDark }
  ownDark.medium = [...own.dark, ...Object.keys(mediumDark)]
  // A site's own surfaces, each built on the site's light context, and on its dark one for `dark:`.
  for (const [name, raw] of Object.entries(rawContexts)) {
    if (BUILT_IN_CONTEXTS.includes(name)) continue
    if (!isSurfaceName(name) || !isMap(raw)) {
      warnings.push(`theme: contexts.${name}: not a context of the site's own (a name of lowercase letters, digits and dashes, holding a map of tokens) — left out`)
      continue
    }
    const set = tokensOf(raw, `contexts.${name}`)
    contexts[name] = { ...contexts.light, ...set }
    own[name] = [...own.light, ...Object.keys(set)]
    if (isMap(raw.dark)) {
      darkContexts[name] = tokensOf(raw.dark, `contexts.${name}.dark`)
      ownDark[name] = [...own.dark, ...Object.keys(darkContexts[name])]
    }
  }

  // ⭐ READABLE TEXT (`readable.js`): each context's text, where the site leaves it to the theme,
  // reads on the context's own surfaces, whatever colours the site picked. A dark version is
  // measured whole (the dark context with its changes over it) and keeps only what differs from
  // the dark context, as it did before.
  const darkAsWritten = contexts.dark
  for (const name of Object.keys(contexts)) contexts[name] = withReadableText(contexts[name], own[name], palettes)
  for (const [name, changes] of Object.entries(darkContexts)) {
    const version = withReadableText({ ...darkAsWritten, ...changes }, ownDark[name], palettes)
    darkContexts[name] = Object.fromEntries(
      Object.entries(version).filter(([token, value]) => Object.hasOwn(changes, token) || value !== contexts.dark[token])
    )
  }

  // Fonts resolve into the font-role namespace after foundation vars are merged
  // (below), so a foundation's font vars can redefine/extend the roles. `mono`
  // is not a built-in role — the code/monospace role is `code`. It flows through
  // as an ordinary name (a foundation may define a `mono` typeface); a
  // post-resolution check nudges a site that set `fonts.mono` expecting code.
  const rawFonts = { ...(rawConfig.fonts || {}) }

  // Normalize and process appearance
  const appearance = normalizeAppearance(rawConfig.appearance)

  // Merge foundation variables with site overrides
  // Splits into context-independent (flat) and context-aware (colorVars)
  const { flat: mergedFoundationVars, colorVars } = keepWritableVars(
    mergeFoundationVars(foundationVars, rawConfig.vars || rawConfig.foundationVars || {}),
    warnings
  )

  // Validate merged foundation vars
  const foundationValidation = validateFoundationVars(mergedFoundationVars)
  if (!foundationValidation.valid) {
    warnings.push(...foundationValidation.errors)
  }

  // Resolve the font-role namespace. The three roles are framework *defaults*;
  // a foundation `type: 'font'` var can redefine a role (retarget applyTo /
  // change the default) or add a new role; the site sets any role's value in
  // `fonts:` (or `vars:`). Everything lands in one map so each --font-<name> is
  // emitted once, site-value-wins. Font vars are split OUT of foundationVars so
  // they aren't also emitted by the generic foundation-var path (which would
  // double-write --font-<name>, the later foundation default clobbering the site).
  const fontRoles = {}
  for (const [name, applyTo] of Object.entries(DEFAULT_FONT_ROLES)) {
    fontRoles[name] = {
      value: DEFAULT_FONTS[name],
      applyTo: [...applyTo],
      foundationOwned: false,
      userSet: false,
    }
  }

  const nonFontVars = {}
  for (const [rawName, cfg] of Object.entries(mergedFoundationVars)) {
    if (!isFontVar(rawName, cfg)) {
      nonFontVars[rawName] = cfg
      continue
    }
    const name = normalizeFontRoleName(rawName)
    const cfgObj = typeof cfg === 'object' ? cfg : { default: cfg }
    const existing = fontRoles[name]
    fontRoles[name] = {
      value: cfgObj.default ?? existing?.value,
      applyTo:
        cfgObj.applyTo !== undefined
          ? normalizeApplyTo(cfgObj.applyTo)
          : existing?.applyTo ?? null,
      foundationOwned: true,
      userSet: false,
    }
  }

  const FONT_LOADING_KEYS = new Set(['import', 'faces'])
  for (const [rawName, value] of Object.entries(rawFonts)) {
    if (FONT_LOADING_KEYS.has(rawName)) continue
    if (!isCssName(rawName) || (value !== null && value !== undefined && !isCssValue(value))) {
      warnings.push(`theme: fonts.${rawName}: ${JSON.stringify(value)} is not a font a stylesheet can hold — left out`)
      continue
    }
    const name = normalizeFontRoleName(rawName)
    const existing = fontRoles[name]
    fontRoles[name] = {
      value,
      applyTo: existing?.applyTo ?? null,
      foundationOwned: existing?.foundationOwned ?? false,
      userSet: true,
    }
  }

  // Per-role application + loading flags. apply: emit the font-family rule when
  // the role has selectors AND is "intended" (site-set or foundation-owned) —
  // a bare framework default is never forced onto a foundation's own typography.
  // load: pull the family through the @font-face / import filter.
  for (const role of Object.values(fontRoles)) {
    const intended = role.foundationOwned || role.userSet
    role.apply = intended && Array.isArray(role.applyTo) && role.applyTo.length > 0
    role.load = intended
  }

  // `mono` is no longer aliased to `code`. Nudge a site that set `fonts.mono`
  // expecting the code font, unless the foundation actually defines a `mono` role.
  if (rawFonts.mono !== undefined && !fontRoles.mono?.foundationOwned) {
    warnings.push('theme.yml `fonts.mono` is not a built-in font role — the code/monospace role is `code`. Rename `fonts.mono` → `fonts.code`.')
  }

  // config.fonts: name→value (for the Theme API) plus import/faces (loading).
  const fonts = {}
  if (rawFonts.import !== undefined) fonts.import = keepLoadableImports(rawFonts.import, warnings)
  if (rawFonts.faces !== undefined) fonts.faces = keepWritableFaces(rawFonts.faces, warnings)
  for (const [name, role] of Object.entries(fontRoles)) {
    fonts[name] = role.value
  }

  // Process code block theme
  // These values are stored for runtime injection by kit's Code component
  // (not converted to CSS here - enables tree-shaking when code blocks aren't used)
  // Passed through exactly as declared — no defaults filled in.
  //
  // A default palette here would defeat the point of the setting downstream: a
  // site naming a bundled theme and overriding one colour would arrive carrying
  // fifteen, and the theme it named would be overridden in full by values it
  // never asked for. Whoever renders code owns the default; this only carries
  // what the site said — less what a stylesheet could not hold, side by side
  // for a pair (`keepWritableCode`, code-theme.js).
  const code = keepWritableCode(rawConfig.code, warnings)

  // The page behind the sections, in the theme's words as a section's background color is, or one
  // for each scheme (`pageBackground`).
  const { background, darkBackground } = pageBackground(rawConfig.background, warnings)

  // Inline text styles (semantic names → CSS declarations). A name is written as
  // `span[<name>]`, each property as a declaration.
  const inline = {}
  for (const [name, styles] of Object.entries(mergeInlineStyles(DEFAULT_INLINE, rawConfig.inline))) {
    if (!isCssName(name)) {
      warnings.push(`theme: inline: \`${name}\` is not a style name — left out`)
      continue
    }
    const mark = MARK_NAMES[name.toLowerCase()]
    if (mark) {
      warnings.push(`theme: inline: \`${name}\` is ${mark}, a mark of its own — \`[text]{${name.toLowerCase()}}\` is drawn as <${MARK_ELEMENTS[mark]}>, never a styled span — left out`)
      continue
    }
    inline[name] = styles && typeof styles === 'object'
      ? keepWritable(styles, `inline.${name}`, warnings, isCssProperty)
      : styles
  }

  // ⭐ NAMED BACKGROUNDS (`backgrounds:`): a background defined once, with the `theme` it needs, which a section picks by its
  // name (`background: glow`), as written: core resolves the name and normalizes the value when a
  // section names it (`Block.namedBackground`). A name is a surface's kind of name, and never one a
  // background value already means — a token (`muted`) or a palette shade (`primary-100`) — so a
  // name cannot shadow a color [Diego, 2026-11-28].
  const backgrounds = {}
  for (const [name, definition] of Object.entries(isMap(rawConfig.backgrounds) ? rawConfig.backgrounds : {})) {
    if (!isSurfaceName(name) || SEMANTIC_TOKENS.includes(name) || /-\d+$/.test(name)) {
      warnings.push(`theme: backgrounds.${name}: not a background's name (lowercase letters, digits and dashes, and no token or palette shade) — left out`)
      continue
    }
    if (typeof definition === 'string' ? !definition.trim() : !isMap(definition)) {
      warnings.push(`theme: backgrounds.${name}: a background is a value such as /images/hero.jpg, or a map (color, gradient, image, video, overlay, theme) — left out`)
      continue
    }
    if (isMap(definition) && definition.surface !== undefined) {
      warnings.push(`theme: backgrounds.${name}.surface is \`theme\`, the theme a section reads in, as a section writes it — \`surface\` is not read`)
    }
    backgrounds[name] = definition
  }

  const config = {
    colors,      // Raw colors for CSS generator
    palettes,    // Generated palettes for Theme class
    contexts,    // each surface's tokens under a light scheme (`light` and `dark` in either)
    darkContexts, // a surface that follows the scheme: what its dark version changes from `contexts.dark`
    fonts,       // name→value (+ import/faces) for the Theme API and loading
    fontRoles,   // resolved font-role map (value/applyTo/apply/load) for CSS gen
    appearance,
    foundationVars: nonFontVars, // NON-font vars only (font vars live in fontRoles)
    colorVars,   // Context-aware vars: { light: {...}, dark: {...} }
    code,        // Code block theme for runtime injection
    background,  // the page's background as CSS: under a light scheme, or in both when it follows the scheme
    ...(darkBackground && { darkBackground }), // the page's own under a dark scheme, when the site gives one
    inline,      // Inline text style definitions
    ...(Object.keys(backgrounds).length > 0 && { backgrounds }), // named backgrounds, as written
  }

  return { config, errors, warnings }
}

/**
 * THE PAGE BACKGROUND (`theme.yml` `background:`), the page behind the sections, as CSS.
 *
 * It takes what a section's background color takes, so a site writes it in the theme's words: a
 * semantic token (`section`, `muted`), which follows the scheme as every token does; a palette
 * shade (`primary-50`, `neutral-900/40`), the same in both schemes; or any other CSS value as
 * written (`#faf7f0`, a gradient, an image's `url()`). A page of its own in each
 * scheme is `{ light, dark }`, the form `vars:` takes; the dark one is drawn only where the site has
 * a dark scheme (`generateDarkSchemeCSS`). ⛔ Until 2026-11-28 it took CSS alone, and the docs offered
 * `light-dark()` for a page that follows the scheme, which drew its light value in both: nothing of
 * ours sets `color-scheme`, which is what `light-dark()` reads.
 *
 * @param {*} raw - `theme.yml`'s `background`
 * @param {string[]} warnings
 * @returns {{ background: string|null, darkBackground: string|null }}
 */
function pageBackground(raw, warnings) {
  // Unset as before: any value that isn't one (`false`, `''`, `null`) leaves the page `section`.
  const given = (value) => Boolean(value)
  const css = (value, where) => {
    const written = typeof value === 'string' ? normalizeColorValue(value.trim()) : value
    if (written !== '' && isCssValue(written)) return String(written)
    warnings.push(`theme: ${where}: ${JSON.stringify(value)} is not a color in the theme's words or a CSS value — left out`)
    return null
  }
  if (!given(raw)) return { background: null, darkBackground: null }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const other = Object.keys(raw).filter((key) => key !== 'light' && key !== 'dark')
    if (other.length > 0) {
      warnings.push(`theme: background: ${other.map((key) => `\`${key}\``).join(', ')} — the page's background is a value, or one for each scheme ({ light, dark }) — not read`)
    }
    return {
      background: given(raw.light) ? css(raw.light, 'background.light') : null,
      darkBackground: given(raw.dark) ? css(raw.dark, 'background.dark') : null,
    }
  }
  return { background: css(raw, 'background'), darkBackground: null }
}

/**
 * Load foundation variables from vars.js export
 *
 * @param {Object} varsModule - Imported vars.js module
 * @returns {Object} Foundation variables
 */
export function extractFoundationVars(varsModule) {
  if (!varsModule) {
    return {}
  }

  // Handle default export
  const module = varsModule.default || varsModule

  // Extract vars property or use whole object
  return module.vars || module
}

/**
 * Check if a foundation has theme variables
 *
 * @param {Object} foundationSchema - Foundation schema.json content
 * @returns {boolean}
 */
export function foundationHasVars(foundationSchema) {
  // Check _self.vars (new), _self.themeVars (legacy), root themeVars (backwards compat)
  return (
    foundationSchema?._self?.vars != null ||
    foundationSchema?._self?.themeVars != null ||
    foundationSchema?.themeVars != null
  )
}

/**
 * Get foundation variables from schema
 * Supports both new 'vars' and legacy 'themeVars' naming
 *
 * @param {Object} foundationSchema - Foundation schema.json content
 * @returns {Object} Foundation variables
 */
export function getFoundationVars(foundationSchema) {
  return (
    foundationSchema?._self?.vars ||
    foundationSchema?._self?.themeVars ||
    foundationSchema?.themeVars ||
    {}
  )
}

export default {
  validateThemeConfig,
  processTheme,
  extractFoundationVars,
  foundationHasVars,
  getFoundationVars,
}
