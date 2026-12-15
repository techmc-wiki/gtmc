import { ARTICLE_LOCALES, SOURCE_ARTICLE_LOCALE } from "@gtmc/preprocess/articles/types"
import { defineRouting } from "next-intl/routing"

export const routing = defineRouting({
  locales: [...ARTICLE_LOCALES],
  defaultLocale: SOURCE_ARTICLE_LOCALE,
  localePrefix: "always",
  alternateLinks: false,
})
