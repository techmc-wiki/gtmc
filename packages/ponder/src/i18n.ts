/**
 * Text that is either a plain string or a small language map.
 *
 * Articles are written in English and Chinese, so scenes carry both variants
 * and resolve them against the reader's locale at runtime.
 */
export type LocalizedText = string | { readonly en?: string; readonly zh?: string }

/**
 * Resolve a localized text for a locale and substitute Java-style parameters.
 *
 * The lookup order matches Ponder: the exact locale, then English, then the
 * first available translation. Parameters use `%s` (sequential) and `%N$s`
 * (positional), as in Java's `String.format`.
 */
export function resolveText(
  text: LocalizedText,
  locale: string,
  params: readonly (string | number)[] = [],
): string {
  const template = typeof text === "string" ? text : resolveLocalized(text, locale)
  return substituteParams(template, params)
}

function resolveLocalized(
  text: { readonly en?: string; readonly zh?: string },
  locale: string,
): string {
  const exact = locale === "en" ? text.en : locale === "zh" ? text.zh : undefined
  if (exact !== undefined) return exact
  if (text.en !== undefined) return text.en
  return Object.values(text).find((value) => value !== undefined) ?? ""
}

function substituteParams(template: string, params: readonly (string | number)[]): string {
  let next = 0
  return template.replaceAll(/%(\d+\$)?s/g, (match, positional: string | undefined) => {
    if (positional !== undefined) {
      const index = Number.parseInt(positional, 10) - 1
      const value = params[index]
      return value === undefined ? match : String(value)
    }
    const value = params[next]
    next += 1
    return value === undefined ? match : String(value)
  })
}
