/**
 * A site's design layer: `shape`, `depth`, `space` and `type` (`headings`, `lines`) in its theme, each
 * a named step on a scale. The theme passes each choice on to the page as one variable naming the
 * step, and holds no scale:
 *
 *   shape: round          →  --uw-shape: var(--uw-shape-round)
 *   type: { lines: tight } →  --uw-lines: var(--uw-lines-tight)
 *
 * The design layer is optional, so its scales are a foundation's, through kit: a foundation that
 * honours it imports `@uniweb/kit/design-layer.css`, which gives each step its value and writes
 * Tailwind's scales from it, and a foundation that doesn't reads none of these variables. A step its
 * foundation doesn't name is a variable nobody defines, which leaves the foundation's own look. What
 * a site sets in `vars:` still wins, as everything on `:root` here wins over a foundation's
 * `@layer theme`.
 *
 * @module @uniweb/theming/design-layer
 */

const STEP = /^[a-z][a-z0-9-]*$/

/**
 * The variables that pass a site's design choices on to its page.
 *
 * @param {Object} theme - the theme as written
 * @param {string[]} [warnings] - where a value that can't name a step is reported
 * @returns {Object<string, string>} variable name → value, empty for a site that chooses nothing
 */
export function designChoices(theme = {}, warnings = []) {
  const vars = {}
  const pass = (key, value) => {
    if (value === undefined || value === null) return
    if (typeof value === 'string' && STEP.test(value)) vars[`uw-${key}`] = `var(--uw-${key}-${value})`
    else warnings.push(`theme: ${key}: \`${typeof value === 'string' ? value : JSON.stringify(value)}\` is not the name of a step, such as \`round\` — left out`)
  }
  for (const key of ['shape', 'depth', 'space']) pass(key, theme[key])
  const type = theme.type
  if (type !== undefined && type !== null) {
    if (typeof type === 'object' && !Array.isArray(type)) for (const key of ['headings', 'lines']) pass(key, type[key])
    else warnings.push('theme: type: a map, such as `type: { headings: dramatic }` — left out')
  }
  return vars
}
